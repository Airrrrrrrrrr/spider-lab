/**
 * Spider Lab 通用补环境监控与反侦察保护底座 v2 (env_proxy.js)
 *
 * 【W3 重构核心升级点（对比 W1 热身版 v1）】：
 * 1. WeakMap 双向缓存（rawToProxy / PROXY_TO_RAW）：
 *    彻底修复 window.self === window / window.window === window 引用恒等性，防循环引用死循环与二次套壳；
 * 2. 原型链全陷阱递归监控 + 返回值自动续挂：
 *    覆盖 get / set / has / deleteProperty / ownKeys / getOwnPropertyDescriptor / getPrototypeOf / apply / construct，
 *    区分属性来源（own / proto / missing），并支持对 createElement() 等方法返回的新对象自动递归监控；
 * 3. 宿主方法 Illegal invocation 自动兜底 + Proxy 不变量守卫：
 *    调用原生内置槽方法（Map/Date/RegExp/访问器）时若 receiver 为 Proxy 抛错，自动以解包后的 rawThis 重试；
 *    访问 configurable:false && writable:false 数据属性时遵守 ECMAScript Proxy Invariant，杜绝引擎崩盘；
 * 4. Function.prototype.toString 私有 WeakMap 彻底隐身：
 *    弃用在函数对象上贴 Symbol 的方案，Object.getOwnPropertySymbols / Reflect.ownKeys 零残留；
 *    提供 makeNativeFunction / protectGetter，对齐真实 Chrome 无 .prototype、不可 new、get/set xxx 特征；
 * 5. 智能降噪去重 + 结构化缺失审计报告：
 *    支持 ignoreProps / ignorePaths / dedupe / onlyMissing，通过 createEnvWatcher 或 getEnvReport(proxy) 一键导出待补清单。
 */

'use strict';

// =========================================================
// 一、 模块私有注册表（外层业务/风控代码绝对无法触达，且支持自动 GC）
// =========================================================
const NATIVE_SOURCE_MAP = new WeakMap();
const PROXY_TO_RAW = new WeakMap();
const PROXY_TO_CONTROLLER = new WeakMap();

const originalFunctionToString = Function.prototype.toString;
let isToStringPatched = false;

const ILLEGAL_INVOCATION_RE =
  /illegal invocation|incompatible receiver|is not a \w+ object|requires that 'this' be/i;

/**
 * 安装一次全局安全的 Function.prototype.toString 拦截器（零 Symbol 痕迹 + 不可 new + 支持 Proxy 穿透）
 */
function installSafeToString() {
  if (isToStringPatched) return;

  // 对象简写方法天然无 .prototype 且不可被 new，100% 对齐 Chrome 原生内置函数特征
  const customToString = {
    toString() {
      if (typeof this === 'function') {
        const direct = NATIVE_SOURCE_MAP.get(this);
        if (direct !== undefined) return direct;

        // 若外部拿到的是被 watchEnv 包装过的函数 Proxy，穿透解包查询原函数伪装源码
        const raw = PROXY_TO_RAW.get(this);
        if (raw !== undefined) {
          const rawMapped = NATIVE_SOURCE_MAP.get(raw);
          if (rawMapped !== undefined) return rawMapped;
        }
      }
      return originalFunctionToString.call(this);
    },
  }.toString;

  NATIVE_SOURCE_MAP.set(customToString, 'function toString() { [native code] }');

  Object.defineProperty(Function.prototype, 'toString', {
    enumerable: false,
    configurable: true,
    writable: true,
    value: customToString,
  });

  isToStringPatched = true;
}

/**
 * 将目标函数伪装成浏览器原生 [native code] 函数（使用私有 WeakMap，目标函数零 Symbol 残留）
 * @param {Function} fn 目标函数
 * @param {string} [funcName] 显示的函数名（默认取 fn.name）
 * @param {string} [customSource] 自定义伪装字符串（如 'function get cookie() { [native code] }'）
 * @returns {Function}
 */
function protectToString(fn, funcName, customSource) {
  if (typeof fn !== 'function') {
    throw new TypeError('protectToString expects a function');
  }
  installSafeToString();
  const name = funcName !== undefined ? funcName : fn.name || '';
  if (funcName !== undefined && fn.name !== name) {
    Object.defineProperty(fn, 'name', {
      value: name,
      writable: false,
      enumerable: false,
      configurable: true,
    });
  }
  NATIVE_SOURCE_MAP.set(fn, customSource || `function ${name}() { [native code] }`);
  return fn;
}

/**
 * 工厂函数：构造高仿真浏览器原生函数（默认无 .prototype、不可 new、对齐 name 与 length）
 * @param {string} name 函数名
 * @param {number} length 形参个数
 * @param {Function} impl 实现逻辑
 * @param {{ constructible?: boolean, customSource?: string }} [options]
 * @returns {Function}
 */
function makeNativeFunction(name, length, impl, options = {}) {
  const { constructible = false, customSource } = options;

  let wrapper;
  if (constructible) {
    wrapper = function (...args) {
      if (new.target) {
        return Reflect.construct(impl, args, new.target);
      }
      return impl.apply(this, args);
    };
  } else {
    // 简写方法：无 prototype 属性，new wrapper() 直接抛出 TypeError: ... is not a constructor
    wrapper = {
      nativeMethod(...args) {
        return impl.apply(this, args);
      },
    }.nativeMethod;
  }

  Object.defineProperty(wrapper, 'name', {
    value: name,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(wrapper, 'length', {
    value: Number.isInteger(length) && length >= 0 ? length : 0,
    writable: false,
    enumerable: false,
    configurable: true,
  });

  return protectToString(wrapper, name, customSource);
}

/**
 * 在目标对象/原型上定义高仿真浏览器原生访问器（get xxx / set xxx）
 * @param {object} target 宿主或原型对象（如 Navigator.prototype / Document.prototype）
 * @param {string} prop 属性名
 * @param {Function | undefined} getter getter 实现
 * @param {Function | undefined} [setter] setter 实现
 * @param {{ enumerable?: boolean, configurable?: boolean }} [options]
 */
function protectGetter(target, prop, getter, setter, options = {}) {
  const descriptor = {
    enumerable: options.enumerable !== false,
    configurable: options.configurable !== false,
  };

  if (typeof getter === 'function') {
    descriptor.get = makeNativeFunction(`get ${prop}`, 0, getter, {
      constructible: false,
      customSource: `function get ${prop}() { [native code] }`,
    });
  }
  if (typeof setter === 'function') {
    descriptor.set = makeNativeFunction(`set ${prop}`, 1, setter, {
      constructible: false,
      customSource: `function set ${prop}() { [native code] }`,
    });
  }

  Object.defineProperty(target, prop, descriptor);
  return target;
}

function isProxy(value) {
  return value !== null && (typeof value === 'object' || typeof value === 'function') && PROXY_TO_RAW.has(value);
}

function unwrapProxy(value) {
  if (value !== null && (typeof value === 'object' || typeof value === 'function') && PROXY_TO_RAW.has(value)) {
    return PROXY_TO_RAW.get(value);
  }
  return value;
}

// =========================================================
// 二、 补环境递归监控代理与结构化审计器
// =========================================================
const DEFAULT_IGNORED_PROPS = new Set([
  'Symbol(Symbol.toPrimitive)',
  'Symbol(Symbol.toStringTag)',
  'Symbol(nodejs.util.inspect.custom)',
  'valueOf',
  'toJSON',
  'toString',
  'then',
  '$$typeof',
]);

// 这些属性必须保持原引用以维持 instanceof / constructor 语义不被破坏
const PASSTHROUGH_IDENTITY_PROPS = new Set(['constructor', 'prototype']);

function formatPreview(val) {
  if (val === null) return 'null';
  if (val === undefined) return 'undefined';
  const t = typeof val;
  if (t === 'string') return JSON.stringify(val.length > 60 ? `${val.slice(0, 60)}...` : val);
  if (t === 'number' || t === 'boolean' || t === 'bigint' || t === 'symbol') return String(val);
  if (t === 'function') return `[Function: ${val.name || 'anonymous'}]`;
  if (Array.isArray(val)) return `[Array(${val.length})]`;
  const tag = Object.prototype.toString.call(val);
  return tag;
}

/**
 * 创建带完整审计控制器的补环境监控代理
 * @param {object} target 被代理的根宿主对象（如 rawWindow）
 * @param {string} [label='env'] 根路径标签（如 'window'）
 * @param {object} [options]
 * @param {boolean} [options.silent=false] 静默模式（不打印日志，但仍照常收集结构化审计报告）
 * @param {boolean} [options.onlyMissing=false] 仅打印缺失属性报警
 * @param {boolean} [options.dedupe=true] 相同路径+同类型日志去重（只打印首次，避免刷屏）
 * @param {boolean} [options.watchCalls=false] 是否打印函数调用日志（报告中始终统计）
 * @param {boolean} [options.watchProbes=false] 是否打印 ownKeys / getOwnPropertyDescriptor / getPrototypeOf 探测日志
 * @param {boolean} [options.wrapFunctions=true] 是否为读取到的方法挂载 apply/construct 代理
 * @param {boolean} [options.wrapReturnValues=true] 是否对方法返回的新对象自动续挂监控代理
 * @param {boolean} [options.bindReceiver=true] 遇到原生内部槽方法 Illegal invocation 时自动解包 this 重试
 * @param {Iterable<string>} [options.ignoreProps] 额外忽略的属性名列表
 * @param {Array<string|RegExp>} [options.ignorePaths] 忽略的路径前缀或正则列表
 * @param {Function} [options.logger=console.log] 自定义日志输出函数
 */
function createEnvWatcher(target, label = 'env', options = {}) {
  const {
    silent = false,
    onlyMissing = false,
    dedupe = true,
    watchCalls = false,
    watchProbes = false,
    wrapFunctions = true,
    wrapReturnValues = true,
    bindReceiver = true,
    ignoreProps = [],
    ignorePaths = [],
    logger = console.log,
  } = options;

  const ignoredPropSet = new Set(DEFAULT_IGNORED_PROPS);
  for (const p of ignoreProps) {
    ignoredPropSet.add(String(p));
  }

  // 每个 watcher 实例持有独立的 raw -> proxy 缓存表，确保同一宿主内引用恒等
  const rawToProxy = new WeakMap();
  const loggedKeys = new Set();

  // 结构化审计状态
  const missingMap = new Map(); // key: `${trap}:${path}` -> { path, trap, count }
  const readMap = new Map();    // key: path -> { count, origin, valueType }
  const writeMap = new Map();   // key: path -> { count, valueType }
  const callMap = new Map();    // key: path -> { count }
  const probeCounts = {
    has: 0,
    deleteProperty: 0,
    ownKeys: 0,
    getOwnPropertyDescriptor: 0,
    getPrototypeOf: 0,
  };

  function isIgnored(propName, fullPath) {
    if (ignoredPropSet.has(propName)) return true;
    for (const rule of ignorePaths) {
      if (rule instanceof RegExp) {
        rule.lastIndex = 0;
        if (rule.test(fullPath)) return true;
      } else if (typeof rule === 'string' && fullPath.startsWith(rule)) {
        return true;
      }
    }
    return false;
  }

  function emitLog(dedupeKey, message) {
    if (silent) return;
    if (dedupe) {
      if (loggedKeys.has(dedupeKey)) return;
      loggedKeys.add(dedupeKey);
    }
    logger(message);
  }

  function recordMissing(trap, fullPath) {
    const key = `${trap}:${fullPath}`;
    const prev = missingMap.get(key);
    if (prev) {
      prev.count += 1;
    } else {
      missingMap.set(key, { path: fullPath, trap, count: 1 });
    }
  }

  function shouldWrapReturn(val) {
    if (!wrapReturnValues) return false;
    if (val === null) return false;
    const t = typeof val;
    if (t !== 'object' && t !== 'function') return false;
    if (val instanceof Promise) return false;
    return true;
  }

  function wrap(obj, pathLabel) {
    if (obj === null || (typeof obj !== 'object' && typeof obj !== 'function')) {
      return obj;
    }
    // 已经是 Proxy，绝不二次套壳
    if (PROXY_TO_RAW.has(obj)) {
      return obj;
    }
    // 已经为该 raw 对象建过 Proxy，直接返回同一个引用，保障 window.self === window
    if (rawToProxy.has(obj)) {
      return rawToProxy.get(obj);
    }

    const proxy = new Proxy(obj, {
      get(t, prop, receiver) {
        const propName = String(prop);
        const fullPath = `${pathLabel}.${propName}`;
        const ownDesc = Object.getOwnPropertyDescriptor(t, prop);

        // 读取属性值：先以 receiver(proxy) 读取以监控 getter 内部 this 访问；
        // 若命中原生内部槽（如 Map.prototype.size）抛 Illegal invocation，则自动回退到 raw target
        let val;
        try {
          val = Reflect.get(t, prop, receiver);
        } catch (err) {
          if (bindReceiver && err instanceof TypeError && ILLEGAL_INVOCATION_RE.test(err.message)) {
            val = Reflect.get(t, prop, t);
          } else {
            throw err;
          }
        }

        const ignored = isIgnored(propName, fullPath);
        if (!ignored) {
          const exists = prop in t;
          const isMissing = val === undefined && !exists;
          const origin = isMissing ? 'missing' : ownDesc !== undefined ? 'own' : 'proto';

          const prevRead = readMap.get(fullPath);
          if (prevRead) {
            prevRead.count += 1;
            prevRead.origin = origin;
            prevRead.valueType = typeof val;
          } else {
            readMap.set(fullPath, { count: 1, origin, valueType: typeof val });
          }

          if (isMissing) {
            recordMissing('get', fullPath);
            emitLog(`missing:get:${fullPath}`, `[MISSING!] ${fullPath} -> (undefined)`);
          } else if (!onlyMissing) {
            emitLog(
              `get:${fullPath}`,
              `[GET:${origin}] ${fullPath} -> (${typeof val}) ${formatPreview(val)}`
            );
          }
        }

        // ECMAScript Proxy Invariant Guard：
        // 不可配置且不可写的数据属性（如 ES6 class.prototype / Object.freeze 属性）必须原样返回 val
        if (ownDesc && !ownDesc.configurable) {
          if ('value' in ownDesc && !ownDesc.writable) {
            return val;
          }
          if (ownDesc.get === undefined && ownDesc.set !== undefined) {
            return undefined;
          }
        }

        // 保持 constructor / prototype 原引用，避免破坏 instanceof 与构造器身份校验
        if (PASSTHROUGH_IDENTITY_PROPS.has(propName)) {
          return val;
        }

        if (val !== null && typeof val === 'object') {
          return wrap(val, fullPath);
        }
        if (wrapFunctions && typeof val === 'function') {
          return wrap(val, fullPath);
        }
        return val;
      },

      set(t, prop, value, receiver) {
        const propName = String(prop);
        const fullPath = `${pathLabel}.${propName}`;
        if (!isIgnored(propName, fullPath)) {
          const prevWrite = writeMap.get(fullPath);
          if (prevWrite) {
            prevWrite.count += 1;
            prevWrite.valueType = typeof value;
          } else {
            writeMap.set(fullPath, { count: 1, valueType: typeof value });
          }
          if (!onlyMissing) {
            emitLog(`set:${fullPath}`, `[SET] ${fullPath} = (${typeof value}) ${formatPreview(value)}`);
          }
        }
        try {
          return Reflect.set(t, prop, value, receiver);
        } catch (err) {
          if (bindReceiver && err instanceof TypeError && ILLEGAL_INVOCATION_RE.test(err.message)) {
            return Reflect.set(t, prop, value, t);
          }
          throw err;
        }
      },

      has(t, prop) {
        probeCounts.has += 1;
        const propName = String(prop);
        const fullPath = `${pathLabel}.${propName}`;
        const exists = Reflect.has(t, prop);

        if (!isIgnored(propName, fullPath)) {
          if (!exists) {
            recordMissing('has', fullPath);
            emitLog(`missing:has:${fullPath}`, `[MISSING:in] "${propName}" in ${pathLabel} -> false`);
          } else if (!onlyMissing && watchProbes) {
            emitLog(`has:${fullPath}`, `[HAS] "${propName}" in ${pathLabel} -> true`);
          }
        }
        return exists;
      },

      deleteProperty(t, prop) {
        probeCounts.deleteProperty += 1;
        const propName = String(prop);
        const fullPath = `${pathLabel}.${propName}`;
        if (!onlyMissing && !isIgnored(propName, fullPath)) {
          emitLog(`delete:${fullPath}`, `[DELETE] ${fullPath}`);
        }
        return Reflect.deleteProperty(t, prop);
      },

      ownKeys(t) {
        probeCounts.ownKeys += 1;
        if (!onlyMissing && watchProbes) {
          emitLog(`ownKeys:${pathLabel}`, `[PROBE:ownKeys] ${pathLabel}`);
        }
        return Reflect.ownKeys(t);
      },

      getOwnPropertyDescriptor(t, prop) {
        probeCounts.getOwnPropertyDescriptor += 1;
        const propName = String(prop);
        const fullPath = `${pathLabel}.${propName}`;
        if (!onlyMissing && watchProbes && !isIgnored(propName, fullPath)) {
          emitLog(`gopd:${fullPath}`, `[PROBE:descriptor] ${fullPath}`);
        }
        return Reflect.getOwnPropertyDescriptor(t, prop);
      },

      getPrototypeOf(t) {
        probeCounts.getPrototypeOf += 1;
        if (!onlyMissing && watchProbes) {
          emitLog(`proto:${pathLabel}`, `[PROBE:getPrototypeOf] ${pathLabel}`);
        }
        return Reflect.getPrototypeOf(t);
      },

      apply(t, thisArg, argArray) {
        const prevCall = callMap.get(pathLabel);
        if (prevCall) {
          prevCall.count += 1;
        } else {
          callMap.set(pathLabel, { count: 1 });
        }

        if (!onlyMissing && watchCalls) {
          emitLog(`call:${pathLabel}`, `[CALL] ${pathLabel}(${argArray.map(formatPreview).join(', ')})`);
        }

        const rawThis = PROXY_TO_RAW.get(thisArg);
        let ret;
        try {
          ret = Reflect.apply(t, thisArg, argArray);
        } catch (err) {
          if (
            bindReceiver &&
            rawThis !== undefined &&
            err instanceof TypeError &&
            ILLEGAL_INVOCATION_RE.test(err.message)
          ) {
            ret = Reflect.apply(t, rawThis, argArray);
          } else {
            throw err;
          }
        }

        if (shouldWrapReturn(ret)) {
          return wrap(ret, `${pathLabel}()`);
        }
        return ret;
      },

      construct(t, argArray, newTarget) {
        const prevCall = callMap.get(`new ${pathLabel}`);
        if (prevCall) {
          prevCall.count += 1;
        } else {
          callMap.set(`new ${pathLabel}`, { count: 1 });
        }

        if (!onlyMissing && watchCalls) {
          emitLog(`new:${pathLabel}`, `[NEW] new ${pathLabel}(${argArray.map(formatPreview).join(', ')})`);
        }

        const rawNewTarget = PROXY_TO_RAW.get(newTarget) || newTarget;
        const instance = Reflect.construct(t, argArray, rawNewTarget);
        if (shouldWrapReturn(instance)) {
          return wrap(instance, `new ${pathLabel}()`);
        }
        return instance;
      },
    });

    rawToProxy.set(obj, proxy);
    PROXY_TO_RAW.set(proxy, obj);
    return proxy;
  }

  function getReport() {
    const missing = Array.from(missingMap.values());
    const missingPaths = Array.from(new Set(missing.map((m) => m.path)));

    let totalMissingHits = 0;
    for (const m of missing) totalMissingHits += m.count;

    let totalReads = 0;
    const reads = {};
    for (const [k, v] of readMap.entries()) {
      totalReads += v.count;
      reads[k] = { ...v };
    }

    let totalWrites = 0;
    const writes = {};
    for (const [k, v] of writeMap.entries()) {
      totalWrites += v.count;
      writes[k] = { ...v };
    }

    let totalCalls = 0;
    const calls = {};
    for (const [k, v] of callMap.entries()) {
      totalCalls += v.count;
      calls[k] = { ...v };
    }

    return {
      label,
      missing,
      missingPaths,
      reads,
      writes,
      calls,
      probes: { ...probeCounts },
      summary: {
        uniqueMissing: missingPaths.length,
        totalMissingHits,
        totalReads,
        totalWrites,
        totalCalls,
      },
    };
  }

  function resetReport() {
    missingMap.clear();
    readMap.clear();
    writeMap.clear();
    callMap.clear();
    loggedKeys.clear();
    probeCounts.has = 0;
    probeCounts.deleteProperty = 0;
    probeCounts.ownKeys = 0;
    probeCounts.getOwnPropertyDescriptor = 0;
    probeCounts.getPrototypeOf = 0;
  }

  function printReport() {
    const report = getReport();
    logger(`\n=== [EnvWatcher Report: ${label}] ===`);
    logger(
      `总读: ${report.summary.totalReads} | 总写: ${report.summary.totalWrites} | 调用: ${report.summary.totalCalls} | 缺失项: ${report.summary.uniqueMissing}`
    );
    if (report.missing.length === 0) {
      logger('✅ 未发现任何缺失环境属性！');
    } else {
      logger('⚠️ 待补缺失属性清单:');
      for (const item of report.missing) {
        logger(`  - [${item.trap}] ${item.path} (命中 ${item.count} 次)`);
      }
    }
    return report;
  }

  const rootProxy = wrap(target, label);
  const controller = {
    proxy: rootProxy,
    getReport,
    resetReport,
    printReport,
  };
  PROXY_TO_CONTROLLER.set(rootProxy, controller);
  return controller;
}

/**
 * 兼容 v1 的快捷入口：直接返回挂载好监控的代理对象
 * 可通过 getEnvReport(proxy) 获取同一份结构化审计报告
 */
function watchEnv(target, label = 'env', options = {}) {
  return createEnvWatcher(target, label, options).proxy;
}

/**
 * 获取由 watchEnv() 创建的根代理对应的结构化缺失审计报告
 */
function getEnvReport(proxy) {
  const controller = PROXY_TO_CONTROLLER.get(proxy);
  return controller ? controller.getReport() : null;
}

module.exports = {
  installSafeToString,
  protectToString,
  makeNativeFunction,
  protectGetter,
  createEnvWatcher,
  watchEnv,
  getEnvReport,
  isProxy,
  unwrapProxy,
};
