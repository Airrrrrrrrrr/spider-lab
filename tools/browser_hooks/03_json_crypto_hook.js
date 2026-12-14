/**
 * [W3 Day 3] 标准化 JSON / 编码(Base64) / Storage 数据层定位 Hook（Snippets / 油猴通用）
 *
 * 适用场景：
 *   1. 正向加密定位：用 JSON.stringify 拦截「待加密/待签名明文对象」序列化瞬间，直接断在加密函数前夕；
 *   2. 响应解密定位：用 JSON.parse 拦截「密文解密成 JSON 字符串后」反序列化瞬间，一秒定位解密出口；
 *   3. 编码与持久化追踪：拦截 btoa / atob 以及 localStorage / sessionStorage 写入（如设备指纹、Token 缓存）。
 *
 * 工程与隐身设计：
 *   - 内置防重入锁（inJsonHook），彻底杜绝 Hook 内部日志触发 JSON.stringify 无限递归；
 *   - 闭包私有 WeakMap 伪装 Function.prototype.toString，支持与 Day 1 / Day 2 三脚本链式共存且零 Symbol 残留。
 *
 * 控制台快捷布控命令：
 *   __YC_DATA_HOOK__.watchStringify(/keyword|page|sign/i, true) // 抓待签名/待加密明文
 *   __YC_DATA_HOOK__.watchParse(/list|items|records/i, true)    // 抓响应解密后的业务 JSON
 *   __YC_DATA_HOOK__.watchJson('token', true)                   // 同时监听 stringify + parse
 *   __YC_DATA_HOOK__.watchCodec(/eyJ|signature/i, false)        // 监听 btoa / atob
 *   __YC_DATA_HOOK__.watchStorage(/token|fp|webId|a1/i, true)   // 监听 localStorage/sessionStorage 写入
 *   __YC_DATA_HOOK__.clearFilters()                             // 恢复默认静默过滤
 *   __YC_DATA_HOOK__.stats()                                    // 查看命中统计与最近样本
 *   __YC_DATA_HOOK__.uninstall()                                // 一键卸载并恢复原生 API
 */

(function installJsonCryptoHook() {
  'use strict';

  const GLOBAL = globalThis;

  if (GLOBAL.__YC_DATA_HOOK__ && GLOBAL.__YC_DATA_HOOK__.installed) {
    console.info('[DataHook] 已处于启用状态，运行 __YC_DATA_HOOK__.stats() 查看命中记录。');
    return;
  }

  const config = {
    enabled: true,
    log: true,
    trace: false,
    maxLogCount: 50,
    json: {
      enabled: true,
      stringifyPattern: null, // 默认不开启全量 stringify 拦截（网页调用极高频），设非空后生效
      parsePattern: null,     // 默认不开启全量 parse 拦截，设非空后生效
      breakOnStringify: false,
      breakOnParse: false,
    },
    codec: {
      enabled: true,
      pattern: null,          // null 时不打扰；设置关键字或正则后开始拦截 btoa/atob
      breakOnHit: false,
    },
    storage: {
      enabled: true,
      logGet: false,
      pattern: null,          // null 时记录所有 setItem；设置关键字/正则后精准过滤 key 或 value
      breakOnHit: false,
    },
  };

  const statsState = {
    totalHits: 0,
    byChannel: Object.create(null),
    recent: [],
  };

  // =========================================================
  // 1. 私有 WeakMap 隐身保护（与 Day 1 / Day 2 链式叠加无冲突）
  // =========================================================
  const nativeSourceMap = new WeakMap();
  const origFnToString = Function.prototype.toString;
  let toStringPatched = false;

  function ensureSafeToString() {
    if (toStringPatched) return;
    const safeToString = function toString() {
      if (typeof this === 'function' && nativeSourceMap.has(this)) {
        return nativeSourceMap.get(this);
      }
      return origFnToString.call(this);
    };
    nativeSourceMap.set(safeToString, 'function toString() { [native code] }');
    Object.defineProperty(Function.prototype, 'toString', {
      value: safeToString,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    toStringPatched = true;
  }

  function cloakNative(fn, name) {
    ensureSafeToString();
    const fnName = name !== undefined ? name : fn.name || '';
    if (fnName && fn.name !== fnName) {
      Object.defineProperty(fn, 'name', {
        value: fnName,
        writable: false,
        enumerable: false,
        configurable: true,
      });
    }
    nativeSourceMap.set(fn, `function ${fnName}() { [native code] }`);
    return fn;
  }

  // =========================================================
  // 2. 匹配与日志工具（JSON / Codec 默认需显式配 pattern 才命中，防刷屏）
  // =========================================================
  function matchRequiredPattern(text, pattern) {
    if (pattern == null || pattern === '') return false;
    const target = String(text == null ? '' : text);
    if (pattern instanceof RegExp) {
      pattern.lastIndex = 0;
      return pattern.test(target);
    }
    return target.toLowerCase().includes(String(pattern).toLowerCase());
  }

  function matchOptionalPattern(text, pattern) {
    if (pattern == null || pattern === '') return true;
    return matchRequiredPattern(text, pattern);
  }

  function recordHit(channel, detail, shouldBreak) {
    statsState.totalHits += 1;
    statsState.byChannel[channel] = (statsState.byChannel[channel] || 0) + 1;

    const entry = { channel, ...detail };
    if (statsState.recent.length >= 30) {
      statsState.recent.shift();
    }
    statsState.recent.push(entry);

    if (config.log && statsState.totalHits <= config.maxLogCount) {
      console.info(`[DataHook][${channel}]`, detail);
      if (config.trace) {
        console.trace(`[DataHook][TRACE][${channel}]`);
      }
      if (statsState.totalHits === config.maxLogCount) {
        console.info('[DataHook] 日志已达上限，后续将静默记录（运行 __YC_DATA_HOOK__.stats() 查看）。');
      }
    }

    if (shouldBreak) {
      // eslint-disable-next-line no-debugger
      debugger;
    }
  }

  // =========================================================
  // 3. 模块一：JSON.stringify & JSON.parse Hook（带防重入锁）
  // =========================================================
  const origJsonStringify = GLOBAL.JSON && GLOBAL.JSON.stringify;
  const origJsonParse = GLOBAL.JSON && GLOBAL.JSON.parse;
  let inJsonHook = false;

  const wrappedJsonStringify =
    typeof origJsonStringify === 'function'
      ? cloakNative(function stringify(value, replacer, space) {
          const result = origJsonStringify.apply(this, arguments);
          if (
            !inJsonHook &&
            config.enabled &&
            config.json.enabled &&
            typeof result === 'string' &&
            matchRequiredPattern(result, config.json.stringifyPattern)
          ) {
            inJsonHook = true;
            try {
              recordHit(
                'json_stringify',
                { length: result.length, preview: result.slice(0, 220) },
                config.json.breakOnStringify
              );
            } finally {
              inJsonHook = false;
            }
          }
          return result;
        }, 'stringify')
      : null;

  const wrappedJsonParse =
    typeof origJsonParse === 'function'
      ? cloakNative(function parse(text, reviver) {
          const rawText = typeof text === 'string' ? text : String(text);
          if (
            !inJsonHook &&
            config.enabled &&
            config.json.enabled &&
            matchRequiredPattern(rawText, config.json.parsePattern)
          ) {
            inJsonHook = true;
            try {
              recordHit(
                'json_parse',
                { length: rawText.length, preview: rawText.slice(0, 220) },
                config.json.breakOnParse
              );
            } finally {
              inJsonHook = false;
            }
          }
          return origJsonParse.apply(this, arguments);
        }, 'parse')
      : null;

  // =========================================================
  // 4. 模块二：Base64 编解码（btoa / atob）Hook
  // =========================================================
  const origBtoa = typeof GLOBAL.btoa === 'function' ? GLOBAL.btoa : null;
  const origAtob = typeof GLOBAL.atob === 'function' ? GLOBAL.atob : null;

  const wrappedBtoa = origBtoa
    ? cloakNative(function btoa(data) {
        const inputStr = String(data);
        const output = origBtoa.apply(this == null ? GLOBAL : this, arguments);
        if (
          config.enabled &&
          config.codec.enabled &&
          (matchRequiredPattern(inputStr, config.codec.pattern) ||
            matchRequiredPattern(output, config.codec.pattern))
        ) {
          recordHit(
            'btoa',
            { input: inputStr.slice(0, 160), output: String(output).slice(0, 160) },
            config.codec.breakOnHit
          );
        }
        return output;
      }, 'btoa')
    : null;

  const wrappedAtob = origAtob
    ? cloakNative(function atob(encoded) {
        const inputStr = String(encoded);
        const output = origAtob.apply(this == null ? GLOBAL : this, arguments);
        if (
          config.enabled &&
          config.codec.enabled &&
          (matchRequiredPattern(inputStr, config.codec.pattern) ||
            matchRequiredPattern(output, config.codec.pattern))
        ) {
          recordHit(
            'atob',
            { input: inputStr.slice(0, 160), output: String(output).slice(0, 160) },
            config.codec.breakOnHit
          );
        }
        return output;
      }, 'atob')
    : null;

  // =========================================================
  // 5. 模块三：Storage.prototype.setItem / getItem Hook
  // =========================================================
  const storageProto = GLOBAL.Storage && GLOBAL.Storage.prototype;
  const origStorageSetItem = storageProto ? storageProto.setItem : null;
  const origStorageGetItem = storageProto ? storageProto.getItem : null;

  function detectStorageKind(instance) {
    try {
      if (instance === GLOBAL.localStorage) return 'localStorage';
      if (instance === GLOBAL.sessionStorage) return 'sessionStorage';
    } catch (_) {
      // 某些受限 iframe 访问 localStorage 会抛 SecurityError，忽略即可
    }
    return 'Storage';
  }

  const wrappedStorageSetItem =
    typeof origStorageSetItem === 'function'
      ? cloakNative(function setItem(key, value) {
          const k = String(key);
          const v = String(value);
          if (config.enabled && config.storage.enabled) {
            const matched =
              matchOptionalPattern(k, config.storage.pattern) ||
              matchOptionalPattern(v, config.storage.pattern);
            if (matched) {
              recordHit(
                'storage_set',
                { storage: detectStorageKind(this), key: k, value: v.slice(0, 180) },
                config.storage.breakOnHit
              );
            }
          }
          return origStorageSetItem.apply(this, arguments);
        }, 'setItem')
      : null;

  const wrappedStorageGetItem =
    typeof origStorageGetItem === 'function'
      ? cloakNative(function getItem(key) {
          const res = origStorageGetItem.apply(this, arguments);
          if (config.enabled && config.storage.enabled && config.storage.logGet) {
            const k = String(key);
            if (matchOptionalPattern(k, config.storage.pattern)) {
              recordHit(
                'storage_get',
                { storage: detectStorageKind(this), key: k, value: res == null ? null : String(res).slice(0, 180) },
                false
              );
            }
          }
          return res;
        }, 'getItem')
      : null;

  // =========================================================
  // 6. 安装 / 卸载与控制台快捷布控 API
  // =========================================================
  function install() {
    if (GLOBAL.JSON) {
      if (wrappedJsonStringify) GLOBAL.JSON.stringify = wrappedJsonStringify;
      if (wrappedJsonParse) GLOBAL.JSON.parse = wrappedJsonParse;
    }
    if (wrappedBtoa) GLOBAL.btoa = wrappedBtoa;
    if (wrappedAtob) GLOBAL.atob = wrappedAtob;
    if (storageProto) {
      if (wrappedStorageSetItem) storageProto.setItem = wrappedStorageSetItem;
      if (wrappedStorageGetItem) storageProto.getItem = wrappedStorageGetItem;
    }
    controller.installed = true;
  }

  function uninstall() {
    if (GLOBAL.JSON) {
      if (origJsonStringify) GLOBAL.JSON.stringify = origJsonStringify;
      if (origJsonParse) GLOBAL.JSON.parse = origJsonParse;
    }
    if (origBtoa) GLOBAL.btoa = origBtoa;
    if (origAtob) GLOBAL.atob = origAtob;
    if (storageProto) {
      if (origStorageSetItem) storageProto.setItem = origStorageSetItem;
      if (origStorageGetItem) storageProto.getItem = origStorageGetItem;
    }
    controller.installed = false;
  }

  const controller = {
    installed: false,
    config,
    install,
    uninstall,
    watchStringify(pattern, breakOnHit = true) {
      config.json.stringifyPattern = pattern;
      config.json.breakOnStringify = Boolean(breakOnHit);
      console.info('[DataHook] JSON.stringify 布控已更新:', { pattern, breakOnHit: Boolean(breakOnHit) });
    },
    watchParse(pattern, breakOnHit = true) {
      config.json.parsePattern = pattern;
      config.json.breakOnParse = Boolean(breakOnHit);
      console.info('[DataHook] JSON.parse 布控已更新:', { pattern, breakOnHit: Boolean(breakOnHit) });
    },
    watchJson(pattern, breakOnHit = true) {
      config.json.stringifyPattern = pattern;
      config.json.parsePattern = pattern;
      config.json.breakOnStringify = Boolean(breakOnHit);
      config.json.breakOnParse = Boolean(breakOnHit);
      console.info('[DataHook] JSON(stringify+parse) 布控已更新:', { pattern, breakOnHit: Boolean(breakOnHit) });
    },
    watchCodec(pattern, breakOnHit = false) {
      config.codec.pattern = pattern;
      config.codec.breakOnHit = Boolean(breakOnHit);
      console.info('[DataHook] btoa/atob 布控已更新:', { pattern, breakOnHit: Boolean(breakOnHit) });
    },
    watchStorage(pattern, breakOnHit = true) {
      config.storage.pattern = pattern;
      config.storage.breakOnHit = Boolean(breakOnHit);
      console.info('[DataHook] Storage.setItem 布控已更新:', { pattern, breakOnHit: Boolean(breakOnHit) });
    },
    clearFilters() {
      config.json.stringifyPattern = null;
      config.json.parsePattern = null;
      config.json.breakOnStringify = false;
      config.json.breakOnParse = false;
      config.codec.pattern = null;
      config.codec.breakOnHit = false;
      config.storage.pattern = null;
      config.storage.breakOnHit = false;
      config.storage.logGet = false;
    },
    resetStats() {
      statsState.totalHits = 0;
      statsState.byChannel = Object.create(null);
      statsState.recent.length = 0;
    },
    stats() {
      return {
        installed: controller.installed,
        enabled: config.enabled,
        totalHits: statsState.totalHits,
        byChannel: { ...statsState.byChannel },
        recent: statsState.recent.slice(),
      };
    },
  };

  Object.defineProperty(GLOBAL, '__YC_DATA_HOOK__', {
    value: controller,
    writable: false,
    enumerable: false,
    configurable: true,
  });

  install();
})();
