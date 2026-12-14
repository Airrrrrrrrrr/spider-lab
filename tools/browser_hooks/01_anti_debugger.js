/**
 * [W3 Day 1] 标准化过无限 debugger Hook 武器库（Snippets / 油猴通用）
 *
 * 适用场景：
 *   1. Chrome DevTools -> Sources -> Snippets：新建片段粘贴后 Ctrl+Enter 运行；
 *   2. Tampermonkey 油猴脚本：在 @run-at document-start 阶段最先注入；
 *   3. Node.js 沙箱验证：require('./01_anti_debugger') 直接挂载到 globalThis。
 *
 * 覆盖 4 大高频无限 debugger 触发路径：
 *   - Function.prototype.constructor & globalThis.Function（如 [].constructor('debugger')()、new Function('de'+'bugger')）
 *   - AsyncFunction.prototype.constructor（如 (async ()=>{}).constructor('debugger')()）
 *   - globalThis.eval（如 eval('debugger')，支持运行期单独关闭以规避直接 eval 局部作用域问题）
 *   - setInterval / setTimeout（同时处理字符串代码定时器与函数体含字面量 debugger 的回调）
 *
 * 隐身保护：
 *   - 使用闭包私有 WeakMap 伪装 Function.prototype.toString，目标函数上不留任何 Symbol/自定义属性；
 *   - Object.getOwnPropertySymbols(fn) 与 Function.prototype.toString.toString() 均无痕迹。
 *
 * 控制台热控命令：
     *   __YC_ANTI_DBG__.stats()            // 查看各渠道命中次数与最近样本
 *   __YC_ANTI_DBG__.config.log = false // 关闭刷屏日志（仍保持拦截）
 *   __YC_ANTI_DBG__.setEvalHook(false) // 遇到页面依赖直接 eval 读局部变量时单独恢复原生 eval
 *   __YC_ANTI_DBG__.uninstall()        // 一键卸载并恢复原生 API
 */

(function installAntiDebugger() {
  'use strict';

  const GLOBAL = globalThis;

  if (GLOBAL.__YC_ANTI_DBG__ && GLOBAL.__YC_ANTI_DBG__.installed) {
    console.info('[AntiDebugger] 已处于启用状态，运行 __YC_ANTI_DBG__.stats() 查看拦截统计。');
    return;
  }

  // 拆分带 /g 与不带 /g 的正则，避免 RegExp.prototype.test 因 lastIndex 状态导致漏判
  const DEBUGGER_TEST_RE = /\bdebugger\b/;
  const DEBUGGER_STRIP_RE = /\bdebugger\b\s*;?/g;

  const config = {
    enabled: true,
    log: true,
    maxLogCount: 20,
    hookFunction: true,
    hookEval: true,
    hookTimers: true,
    blockTimerDebuggerFn: true,
  };

  const statsState = {
    totalHits: 0,
    byType: Object.create(null),
    recentSamples: [],
  };

  // =========================================================
  // 1. 私有 WeakMap 实现 Function.prototype.toString 隐身保护
  //    （比 Object.defineProperty(fn, Symbol) 更隐蔽，规避 getOwnPropertySymbols 检测）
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

  function stripDebugger(code) {
    return code.replace(DEBUGGER_STRIP_RE, '');
  }

  function recordHit(type, rawSample) {
    statsState.totalHits += 1;
    statsState.byType[type] = (statsState.byType[type] || 0) + 1;

    const preview = String(rawSample).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (statsState.recentSamples.length < 15) {
      statsState.recentSamples.push({ type, preview });
    } else {
      statsState.recentSamples.shift();
      statsState.recentSamples.push({ type, preview });
    }

    if (config.log && statsState.totalHits <= config.maxLogCount) {
      console.info(`[AntiDebugger][HIT #${statsState.totalHits}] ${type} => "${preview}"`);
      if (statsState.totalHits === config.maxLogCount) {
        console.info('[AntiDebugger] 日志已达上限，后续将静默拦截（运行 __YC_ANTI_DBG__.stats() 查看统计）。');
      }
    }
  }

  // =========================================================
  // 2. 备份原生函数引用
  // =========================================================
  const origFunction = Function;
  const asyncProto = Object.getPrototypeOf(async function () {});
  const origAsyncFunction = asyncProto ? asyncProto.constructor : null;
  const origEval = GLOBAL.eval;
  const origSetInterval = GLOBAL.setInterval;
  const origSetTimeout = GLOBAL.setTimeout;

  // =========================================================
  // 3. 构造各渠道拦截器
  // =========================================================

  // 3.1 Function & Function.prototype.constructor（声明 1 个形参保持 Function.length === 1）
  const WrappedFunction = cloakNative(function Function(body) {
    const args = Array.prototype.slice.call(arguments);
    if (config.enabled && config.hookFunction && args.length > 0) {
      const lastIdx = args.length - 1;
      const rawBody = args[lastIdx];
      if (typeof rawBody === 'string' && DEBUGGER_TEST_RE.test(rawBody)) {
        args[lastIdx] = stripDebugger(rawBody);
        recordHit('Function', rawBody);
      }
    }
    return origFunction.apply(this, args);
  }, 'Function');
  WrappedFunction.prototype = origFunction.prototype;

  // 3.2 AsyncFunction.prototype.constructor（防 (async ()=>{}).constructor('debugger')() 绕过）
  const WrappedAsyncFunction = origAsyncFunction
    ? cloakNative(function AsyncFunction(body) {
        const args = Array.prototype.slice.call(arguments);
        if (config.enabled && config.hookFunction && args.length > 0) {
          const lastIdx = args.length - 1;
          const rawBody = args[lastIdx];
          if (typeof rawBody === 'string' && DEBUGGER_TEST_RE.test(rawBody)) {
            args[lastIdx] = stripDebugger(rawBody);
            recordHit('AsyncFunction', rawBody);
          }
        }
        return origAsyncFunction.apply(this, args);
      }, 'AsyncFunction')
    : null;
  if (WrappedAsyncFunction) {
    WrappedAsyncFunction.prototype = asyncProto;
  }

  // 3.3 eval（注意：严格模式下不可声明名为 eval 的函数表达式，由 cloakNative 将 .name 与 toString 对齐为 eval）
  const WrappedEval =
    typeof origEval === 'function'
          ? cloakNative(function wrappedEval(code) {
          if (config.enabled && config.hookEval && typeof code === 'string' && DEBUGGER_TEST_RE.test(code)) {
            const cleaned = stripDebugger(code);
            recordHit('eval', code);
            return origEval.call(GLOBAL, cleaned);
          }
          return origEval.call(GLOBAL, code);
        }, 'eval')
      : null;

  // 3.4 setInterval / setTimeout
  function createWrappedTimer(origTimer, timerName) {
    if (typeof origTimer !== 'function') return null;
    return cloakNative(function (handler) {
      const args = Array.prototype.slice.call(arguments);
      if (config.enabled && config.hookTimers) {
        if (typeof handler === 'string' && DEBUGGER_TEST_RE.test(handler)) {
          const cleaned = stripDebugger(handler).trim();
          recordHit(`${timerName}(string)`, handler);
          if (!cleaned) {
            return 0;
          }
          args[0] = cleaned;
        } else if (typeof handler === 'function' && config.blockTimerDebuggerFn) {
          const fnSrc = origFnToString.call(handler);
          if (DEBUGGER_TEST_RE.test(fnSrc)) {
            recordHit(`${timerName}(fn)`, fnSrc);
            return 0;
          }
        }
      }
      return origTimer.apply(this == null ? GLOBAL : this, args);
    }, timerName);
  }

  const WrappedSetInterval = createWrappedTimer(origSetInterval, 'setInterval');
  const WrappedSetTimeout = createWrappedTimer(origSetTimeout, 'setTimeout');

  // =========================================================
  // 4. 安装 / 卸载与控制台热控面板
  // =========================================================
  function install() {
    Object.defineProperty(origFunction.prototype, 'constructor', {
      value: WrappedFunction,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    GLOBAL.Function = WrappedFunction;

    if (asyncProto && WrappedAsyncFunction) {
      Object.defineProperty(asyncProto, 'constructor', {
        value: WrappedAsyncFunction,
        writable: true,
        enumerable: false,
        configurable: true,
      });
    }

    if (config.hookEval && WrappedEval) {
      GLOBAL.eval = WrappedEval;
    }
    if (WrappedSetInterval) {
      GLOBAL.setInterval = WrappedSetInterval;
    }
    if (WrappedSetTimeout) {
      GLOBAL.setTimeout = WrappedSetTimeout;
    }
    controller.installed = true;
  }

  function uninstall() {
    Object.defineProperty(origFunction.prototype, 'constructor', {
      value: origFunction,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    GLOBAL.Function = origFunction;

    if (asyncProto && origAsyncFunction) {
      Object.defineProperty(asyncProto, 'constructor', {
        value: origAsyncFunction,
        writable: true,
        enumerable: false,
        configurable: true,
      });
    }

    if (typeof origEval === 'function') {
      GLOBAL.eval = origEval;
    }
    if (typeof origSetInterval === 'function') {
      GLOBAL.setInterval = origSetInterval;
    }
    if (typeof origSetTimeout === 'function') {
      GLOBAL.setTimeout = origSetTimeout;
    }
    controller.installed = false;
  }

  const controller = {
    installed: false,
    config,
    install,
    uninstall,
    enable() {
      config.enabled = true;
      if (!controller.installed) install();
    },
    disable() {
      config.enabled = false;
    },
    setEvalHook(enable) {
      config.hookEval = Boolean(enable);
      if (controller.installed && typeof origEval === 'function') {
        GLOBAL.eval = config.hookEval ? WrappedEval : origEval;
      }
    },
    resetStats() {
      statsState.totalHits = 0;
      statsState.byType = Object.create(null);
      statsState.recentSamples.length = 0;
    },
    stats() {
      return {
        installed: controller.installed,
        enabled: config.enabled,
        totalHits: statsState.totalHits,
        byType: { ...statsState.byType },
        recentSamples: statsState.recentSamples.slice(),
      };
    },
  };

  Object.defineProperty(GLOBAL, '__YC_ANTI_DBG__', {
    value: controller,
    writable: false,
    enumerable: false,
    configurable: true,
  });

  install();
})();
