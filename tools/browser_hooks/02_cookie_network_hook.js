/**
 * [W3 Day 2] 标准化 Cookie / Header / XHR & Fetch 网络层定位 Hook（Snippets / 油猴通用）
 *
 * 适用场景：
 *   1. 快速定位动态 Cookie 生成入口（如瑞数后缀 T Cookie、小红书 a1 / web_session、__ac_signature）；
 *   2. 快速定位自定义签名请求头生成栈（如 x-s / x-t / x-sign / a_bogus / Authorization）；
 *   3. 零依赖、支持与 01_anti_debugger.js 链式共存，均使用闭包私有 WeakMap 隐藏 Function.prototype.toString。
 *
 * 控制台一键布控三板斧：
 *   __YC_NET_HOOK__.watchCookie(/FSSBBIl|a1|__ac_signature/i, true) // 写指定 Cookie 时直接断住
 *   __YC_NET_HOOK__.watchHeader(/^x-s$|^x-t$|sign/i, true)          // 设置指定请求头时直接断住
 *   __YC_NET_HOOK__.watchUrl('/api/sns/web/v1/search', false)       // 仅跟踪目标接口 URL
 *   __YC_NET_HOOK__.clearFilters()                                  // 清空过滤，恢复全量观察
 *   __YC_NET_HOOK__.stats()                                         // 查看命中统计与最近样本
 *   __YC_NET_HOOK__.uninstall()                                     // 一键卸载并恢复原生 API
 */

(function installCookieNetworkHook() {
  'use strict';

  const GLOBAL = globalThis;

  if (GLOBAL.__YC_NET_HOOK__ && GLOBAL.__YC_NET_HOOK__.installed) {
    console.info('[NetHook] 已处于启用状态，运行 __YC_NET_HOOK__.stats() 查看命中记录。');
    return;
  }

  const config = {
    enabled: true,
    log: true,
    trace: false, // 设为 true 时每次命中自动打印调用栈
    maxLogCount: 50,
    cookie: {
      enabled: true,
      logRead: false, // 读取 cookie 频次极高，默认关闭避免刷屏
      keyPattern: null, // 支持字符串或 RegExp，null 表示全量观察
      breakOnHit: false, // 默认仅打印不中断，调用 watchCookie(..., true) 时开启断停
    },
    xhr: {
      enabled: true,
      logOpen: false,
      logSend: false,
      urlPattern: null,
      headerPattern: null,
      breakOnHit: false,
    },
    fetch: {
      enabled: true,
      urlPattern: null,
      headerPattern: null,
      breakOnHit: false,
    },
  };

  const statsState = {
    totalHits: 0,
    byChannel: Object.create(null),
    recent: [],
  };

  // =========================================================
  // 1. 私有 WeakMap 隐身保护（支持与 01_anti_debugger.js 链式叠加）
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

  function cloakNative(fn, name, customSource) {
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
    nativeSourceMap.set(fn, customSource || `function ${fnName}() { [native code] }`);
    return fn;
  }

  // =========================================================
  // 2. 通用匹配与日志工具
  // =========================================================
  function matchPattern(text, pattern) {
    if (pattern == null || pattern === '') return true;
    const target = String(text == null ? '' : text);
    if (pattern instanceof RegExp) {
      pattern.lastIndex = 0;
      return pattern.test(target);
    }
    return target.toLowerCase().includes(String(pattern).toLowerCase());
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
      console.info(`[NetHook][${channel}]`, detail);
      if (config.trace) {
        console.trace(`[NetHook][TRACE][${channel}]`);
      }
      if (statsState.totalHits === config.maxLogCount) {
        console.info('[NetHook] 日志已达上限，后续将静默记录（运行 __YC_NET_HOOK__.stats() 查看）。');
      }
    }

    if (shouldBreak) {
      // eslint-disable-next-line no-debugger
      debugger;
    }
  }

  function normalizeHeaders(rawHeaders) {
    const out = {};
    if (!rawHeaders) return out;
    if (typeof rawHeaders.forEach === 'function' && typeof rawHeaders.get === 'function') {
      rawHeaders.forEach((value, key) => {
        out[String(key)] = String(value);
      });
      return out;
    }
    if (Array.isArray(rawHeaders)) {
      for (const pair of rawHeaders) {
        if (Array.isArray(pair) && pair.length >= 2) {
          out[String(pair[0])] = String(pair[1]);
        }
      }
      return out;
    }
    if (typeof rawHeaders === 'object') {
      for (const [k, v] of Object.entries(rawHeaders)) {
        out[String(k)] = String(v);
      }
    }
    return out;
  }

  function findMatchedHeaders(headersObj, headerPattern) {
    const entries = Object.entries(headersObj);
    if (!headerPattern) return entries;
    return entries.filter(([k]) => matchPattern(k, headerPattern));
  }

  // =========================================================
  // 3. 模块一：Document.prototype.cookie Hook
  // =========================================================
  let cookieHost = null;
  let origCookieDesc = null;

  function locateCookieHost() {
    if (GLOBAL.Document && GLOBAL.Document.prototype) {
      const protoDesc = Object.getOwnPropertyDescriptor(GLOBAL.Document.prototype, 'cookie');
      if (protoDesc && protoDesc.configurable !== false) {
        return { host: GLOBAL.Document.prototype, desc: protoDesc };
      }
    }
    if (GLOBAL.document) {
      const ownDesc = Object.getOwnPropertyDescriptor(GLOBAL.document, 'cookie');
      if (ownDesc && ownDesc.configurable !== false) {
        return { host: GLOBAL.document, desc: ownDesc };
      }
    }
    return null;
  }

  const cookieInfo = locateCookieHost();
  if (cookieInfo) {
    cookieHost = cookieInfo.host;
    origCookieDesc = cookieInfo.desc;
  }

  const wrappedCookieGet =
    origCookieDesc && typeof origCookieDesc.get === 'function'
      ? cloakNative(
          function () {
            const val = origCookieDesc.get.call(this);
            if (config.enabled && config.cookie.enabled && config.cookie.logRead) {
              if (matchPattern(val, config.cookie.keyPattern)) {
                recordHit('cookie_get', { preview: String(val).slice(0, 120) }, false);
              }
            }
            return val;
          },
          'get cookie',
          'function get cookie() { [native code] }'
        )
      : null;

  const wrappedCookieSet =
    origCookieDesc && typeof origCookieDesc.set === 'function'
      ? cloakNative(
          function (value) {
            const strVal = String(value);
            if (config.enabled && config.cookie.enabled) {
              const eqIdx = strVal.indexOf('=');
              const cookieKey = eqIdx >= 0 ? strVal.slice(0, eqIdx).trim() : strVal.trim();
              const hit =
                matchPattern(cookieKey, config.cookie.keyPattern) ||
                matchPattern(strVal, config.cookie.keyPattern);
              if (hit) {
                recordHit(
                  'cookie_set',
                  { key: cookieKey, raw: strVal.slice(0, 200) },
                  config.cookie.breakOnHit
                );
              }
            }
            return origCookieDesc.set.call(this, value);
          },
          'set cookie',
          'function set cookie() { [native code] }'
        )
      : null;

  // =========================================================
  // 4. 模块二：XMLHttpRequest.prototype Hook（WeakMap 零实例污染）
  // =========================================================
  const xhrProto = GLOBAL.XMLHttpRequest && GLOBAL.XMLHttpRequest.prototype;
  const origXhrOpen = xhrProto ? xhrProto.open : null;
  const origXhrSetHeader = xhrProto ? xhrProto.setRequestHeader : null;
  const origXhrSend = xhrProto ? xhrProto.send : null;
  const xhrMetaMap = new WeakMap();

  const wrappedXhrOpen =
    typeof origXhrOpen === 'function'
      ? cloakNative(function open(method, url) {
          const meta = {
            method: String(method || 'GET').toUpperCase(),
            url: String(url || ''),
            headers: {},
          };
          xhrMetaMap.set(this, meta);

          if (config.enabled && config.xhr.enabled && config.xhr.logOpen) {
            if (matchPattern(meta.url, config.xhr.urlPattern)) {
              recordHit('xhr_open', { method: meta.method, url: meta.url }, config.xhr.breakOnHit);
            }
          }
          return origXhrOpen.apply(this, arguments);
        }, 'open')
      : null;

  const wrappedXhrSetHeader =
    typeof origXhrSetHeader === 'function'
      ? cloakNative(function setRequestHeader(header, value) {
          let meta = xhrMetaMap.get(this);
          if (!meta) {
            meta = { method: 'UNKNOWN', url: '', headers: {} };
            xhrMetaMap.set(this, meta);
          }
          const key = String(header);
          const val = String(value);
          meta.headers[key] = val;

          if (config.enabled && config.xhr.enabled) {
            const urlOk = matchPattern(meta.url, config.xhr.urlPattern);
            const headerOk = matchPattern(key, config.xhr.headerPattern);
            if (urlOk && headerOk) {
              recordHit(
                'xhr_header',
                { method: meta.method, url: meta.url, header: key, value: val.slice(0, 160) },
                config.xhr.breakOnHit
              );
            }
          }
          return origXhrSetHeader.apply(this, arguments);
        }, 'setRequestHeader')
      : null;

  const wrappedXhrSend =
    typeof origXhrSend === 'function'
      ? cloakNative(function send(body) {
          if (config.enabled && config.xhr.enabled && config.xhr.logSend) {
            const meta = xhrMetaMap.get(this) || { method: 'UNKNOWN', url: '', headers: {} };
            if (matchPattern(meta.url, config.xhr.urlPattern)) {
              const bodyPreview =
                typeof body === 'string' ? body.slice(0, 200) : body == null ? null : `[${typeof body}]`;
              recordHit(
                'xhr_send',
                { method: meta.method, url: meta.url, headers: { ...meta.headers }, body: bodyPreview },
                false
              );
            }
          }
          return origXhrSend.apply(this, arguments);
        }, 'send')
      : null;

  // =========================================================
  // 5. 模块三：globalThis.fetch Hook（完整覆盖 4 种 Headers 形态）
  // =========================================================
  const origFetch = typeof GLOBAL.fetch === 'function' ? GLOBAL.fetch : null;

  const wrappedFetch = origFetch
    ? cloakNative(function fetch(input, init) {
        if (config.enabled && config.fetch.enabled) {
          const isRequestObj = input && typeof input === 'object' && 'url' in input;
          const url = isRequestObj ? String(input.url) : String(input || '');
          const method = String(
            (init && init.method) || (isRequestObj && input.method) || 'GET'
          ).toUpperCase();

          // 遵循 Fetch 规范：init.headers 优先覆盖 Request.headers
          const rawHeaders =
            init && init.headers != null
              ? init.headers
              : isRequestObj && input.headers != null
                ? input.headers
                : null;
          const headersObj = normalizeHeaders(rawHeaders);

          const urlOk = matchPattern(url, config.fetch.urlPattern);
          const matchedHeaders = findMatchedHeaders(headersObj, config.fetch.headerPattern);
          const headerOk = !config.fetch.headerPattern || matchedHeaders.length > 0;

          if (urlOk && headerOk) {
            recordHit(
              'fetch',
              {
                method,
                url,
                headers: headersObj,
                matchedHeaders: Object.fromEntries(matchedHeaders),
              },
              config.fetch.breakOnHit
            );
          }
        }
        return origFetch.apply(this == null ? GLOBAL : this, arguments);
      }, 'fetch')
    : null;

  // =========================================================
  // 6. 安装 / 卸载与控制台快捷布控 API
  // =========================================================
  function install() {
    if (cookieHost && origCookieDesc && wrappedCookieGet && wrappedCookieSet) {
      Object.defineProperty(cookieHost, 'cookie', {
        get: wrappedCookieGet,
        set: wrappedCookieSet,
        enumerable: origCookieDesc.enumerable,
        configurable: true,
      });
    }
    if (xhrProto) {
      if (wrappedXhrOpen) xhrProto.open = wrappedXhrOpen;
      if (wrappedXhrSetHeader) xhrProto.setRequestHeader = wrappedXhrSetHeader;
      if (wrappedXhrSend) xhrProto.send = wrappedXhrSend;
    }
    if (wrappedFetch) {
      GLOBAL.fetch = wrappedFetch;
    }
    controller.installed = true;
  }

  function uninstall() {
    if (cookieHost && origCookieDesc) {
      Object.defineProperty(cookieHost, 'cookie', origCookieDesc);
    }
    if (xhrProto) {
      if (origXhrOpen) xhrProto.open = origXhrOpen;
      if (origXhrSetHeader) xhrProto.setRequestHeader = origXhrSetHeader;
      if (origXhrSend) xhrProto.send = origXhrSend;
    }
    if (origFetch) {
      GLOBAL.fetch = origFetch;
    }
    controller.installed = false;
  }

  const controller = {
    installed: false,
    config,
    install,
    uninstall,
    watchCookie(pattern, breakOnHit = true) {
      config.cookie.keyPattern = pattern;
      config.cookie.breakOnHit = Boolean(breakOnHit);
      console.info('[NetHook] Cookie 布控已更新:', { keyPattern: pattern, breakOnHit: config.cookie.breakOnHit });
    },
    watchHeader(pattern, breakOnHit = true) {
      config.xhr.headerPattern = pattern;
      config.fetch.headerPattern = pattern;
      config.xhr.breakOnHit = Boolean(breakOnHit);
      config.fetch.breakOnHit = Boolean(breakOnHit);
      console.info('[NetHook] Header 布控已更新:', { headerPattern: pattern, breakOnHit: Boolean(breakOnHit) });
    },
    watchUrl(pattern, breakOnHit = false) {
      config.xhr.urlPattern = pattern;
      config.fetch.urlPattern = pattern;
      config.xhr.logOpen = true;
      config.xhr.breakOnHit = Boolean(breakOnHit);
      config.fetch.breakOnHit = Boolean(breakOnHit);
      console.info('[NetHook] URL 布控已更新:', { urlPattern: pattern, breakOnHit: Boolean(breakOnHit) });
    },
    clearFilters() {
      config.cookie.keyPattern = null;
      config.cookie.breakOnHit = false;
      config.xhr.urlPattern = null;
      config.xhr.headerPattern = null;
      config.xhr.logOpen = false;
      config.xhr.breakOnHit = false;
      config.fetch.urlPattern = null;
      config.fetch.headerPattern = null;
      config.fetch.breakOnHit = false;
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

  Object.defineProperty(GLOBAL, '__YC_NET_HOOK__', {
    value: controller,
    writable: false,
    enumerable: false,
    configurable: true,
  });

  install();
})();
