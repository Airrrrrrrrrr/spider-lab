/**
 * env_proxy.js v2 自动化对抗测试套件（Node 20+ 内置 node:test，零额外依赖）
 *
 * 运行命令（在 D:\spider 根目录执行）：
 *   npm --prefix sign_service test
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  installSafeToString,
  protectToString,
  makeNativeFunction,
  protectGetter,
  createEnvWatcher,
  watchEnv,
  getEnvReport,
  isProxy,
  unwrapProxy,
} = require('../sandbox/env_proxy');

// =========================================================
// 一、 Function.prototype.toString 隐身与原生函数工厂测试
// =========================================================

test('1. protectToString 使用私有 WeakMap 隐身，零 Symbol 泄露且支持自检', () => {
  const fakeFn = protectToString(function createElement(tag) {
    return { tagName: String(tag).toUpperCase() };
  }, 'createElement');

  assert.equal(fakeFn('div').tagName, 'DIV');
  assert.equal(fakeFn.toString(), 'function createElement() { [native code] }');
  assert.equal(Function.prototype.toString.call(fakeFn), 'function createElement() { [native code] }');
  assert.equal(Function.prototype.toString.toString(), 'function toString() { [native code] }');

  // 关键反侦察断言：目标函数与 toString 自身均不得残留任何 Symbol 属性
  assert.equal(Object.getOwnPropertySymbols(fakeFn).length, 0);
  assert.equal(Object.getOwnPropertySymbols(Function.prototype.toString).length, 0);
  assert.equal('prototype' in Function.prototype.toString, false);
  assert.throws(() => new Function.prototype.toString(), TypeError);
});

test('2. Function.prototype.toString 对非函数 this 与普通未保护函数保持原生语义', () => {
  installSafeToString();
  assert.throws(() => Function.prototype.toString.call(123), TypeError);
  assert.throws(() => Function.prototype.toString.call(null), TypeError);
  assert.throws(() => Function.prototype.toString.call({}), TypeError);

  function normalUserFn(x) {
    return x + 1;
  }
  assert.equal(normalUserFn.toString().includes('return x + 1'), true);
});

test('3. makeNativeFunction 构造高仿真无 prototype 不可 new 方法与可构造类', () => {
  const nativeAtob = makeNativeFunction('atob', 1, (b64) =>
    Buffer.from(b64, 'base64').toString('utf8')
  );

  assert.equal(nativeAtob('aGVsbG8='), 'hello');
  assert.equal(nativeAtob.name, 'atob');
  assert.equal(nativeAtob.length, 1);
  assert.equal('prototype' in nativeAtob, false);
  assert.equal(nativeAtob.toString(), 'function atob() { [native code] }');
  assert.equal(Object.getOwnPropertySymbols(nativeAtob).length, 0);
  assert.throws(() => new nativeAtob('aGVsbG8='), TypeError);

  const NativeImage = makeNativeFunction(
    'Image',
    0,
    function ImageImpl(w, h) {
      this.width = w || 0;
      this.height = h || 0;
    },
    { constructible: true }
  );
  assert.equal('prototype' in NativeImage, true);
  assert.equal(NativeImage.toString(), 'function Image() { [native code] }');
  const img = new NativeImage(100, 200);
  assert.equal(img instanceof NativeImage, true);
  assert.equal(img.width, 100);
});

test('4. protectGetter 在原型上对齐 Chrome 原生 get/set 描述符特征', () => {
  class FakeDocument {}
  let cookieVal = 'init=1';
  protectGetter(
    FakeDocument.prototype,
    'cookie',
    function () {
      return cookieVal;
    },
    function (v) {
      cookieVal = String(v);
    }
  );

  const desc = Object.getOwnPropertyDescriptor(FakeDocument.prototype, 'cookie');
  assert.equal(desc.get.name, 'get cookie');
  assert.equal(desc.get.length, 0);
  assert.equal(desc.get.toString(), 'function get cookie() { [native code] }');
  assert.equal('prototype' in desc.get, false);
  assert.equal(Object.getOwnPropertySymbols(desc.get).length, 0);

  assert.equal(desc.set.name, 'set cookie');
  assert.equal(desc.set.length, 1);
  assert.equal(desc.set.toString(), 'function set cookie() { [native code] }');
  assert.equal('prototype' in desc.set, false);

  const doc = new FakeDocument();
  assert.equal(doc.cookie, 'init=1');
  doc.cookie = 'a1=xyz';
  assert.equal(doc.cookie, 'a1=xyz');
});

// =========================================================
// 二、 WeakMap 双向缓存、引用恒等性与循环引用测试
// =========================================================

test('5. WeakMap 双向缓存保证 window.self === window 与重复访问引用恒等', () => {
  const rawWindow = {
    navigator: { userAgent: 'Chrome/131' },
  };
  rawWindow.self = rawWindow;
  rawWindow.window = rawWindow;
  rawWindow.top = rawWindow;
  rawWindow.navigator.owner = rawWindow;

  const proxyWindow = watchEnv(rawWindow, 'window', { silent: true });

  assert.equal(isProxy(proxyWindow), true);
  assert.equal(unwrapProxy(proxyWindow), rawWindow);
  assert.equal(proxyWindow.self === proxyWindow, true);
  assert.equal(proxyWindow.window === proxyWindow, true);
  assert.equal(proxyWindow.self.window.top === proxyWindow, true);
  assert.equal(proxyWindow.navigator === proxyWindow.navigator, true);
  assert.equal(proxyWindow.navigator.owner === proxyWindow, true);
  // 再次对已代理对象调用 watchEnv 不得二次套壳
  assert.equal(watchEnv(proxyWindow, 'window', { silent: true }) === proxyWindow, true);
});

// =========================================================
// 三、 原型链递归监控、instanceof 与 Proxy 穿透 toString
// =========================================================

test('6. 原型链属性来源区分（own / proto / missing）与 instanceof / constructor 保持一致', () => {
  class Navigator {}
  protectGetter(Navigator.prototype, 'userAgent', function () {
    return 'Mozilla/5.0 Chrome/131';
  });
  Navigator.prototype.sendBeacon = makeNativeFunction('sendBeacon', 2, () => true);

  const rawNav = new Navigator();
  rawNav.ownFlag = 1;

  const rawWindow = { Navigator, navigator: rawNav };
  const watcher = createEnvWatcher(rawWindow, 'window', { silent: true });
  const win = watcher.proxy;

  assert.equal(win.navigator instanceof Navigator, true);
  assert.equal(win.navigator instanceof win.Navigator, true);
  assert.equal(win.navigator.constructor === Navigator, true);
  assert.equal(win.navigator.ownFlag, 1);
  assert.equal(win.navigator.userAgent, 'Mozilla/5.0 Chrome/131');
  assert.equal(win.navigator.sendBeacon('/log', 'ok'), true);
  assert.equal(win.navigator.plugins, undefined);

  // Proxy 包装后的方法调用 .toString() 依然穿透查询到原生伪装源码
  assert.equal(win.navigator.sendBeacon.toString(), 'function sendBeacon() { [native code] }');
  assert.equal(
    Function.prototype.toString.call(win.navigator.sendBeacon),
    'function sendBeacon() { [native code] }'
  );

  const report = watcher.getReport();
  assert.equal(report.reads['window.navigator.ownFlag'].origin, 'own');
  assert.equal(report.reads['window.navigator.userAgent'].origin, 'proto');
  assert.equal(report.reads['window.navigator.sendBeacon'].origin, 'proto');
  assert.equal(report.reads['window.navigator.plugins'].origin, 'missing');
  assert.deepEqual(report.missingPaths, ['window.navigator.plugins']);
});

test('7. 方法返回值自动递归监控（如 document.createElement("canvas").getContext）', () => {
  const rawWindow = {
    document: {
      createElement: makeNativeFunction('createElement', 1, (tag) => ({
        tagName: String(tag).toUpperCase(),
        getContext: makeNativeFunction('getContext', 1, () => ({
          fillText: makeNativeFunction('fillText', 3, () => undefined),
        })),
      })),
    },
  };

  const watcher = createEnvWatcher(rawWindow, 'window', { silent: true });
  const win = watcher.proxy;

  const canvas = win.document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.fillText('fp', 0, 0);
  // 故意读取缺失属性
  void ctx.measureText;

  const report = watcher.getReport();
  assert.equal(report.calls['window.document.createElement'].count, 1);
  assert.equal(report.calls['window.document.createElement().getContext'].count, 1);
  assert.equal(
    report.missingPaths.includes('window.document.createElement().getContext().measureText'),
    true
  );
});

// =========================================================
// 四、 Illegal invocation 兜底与 ECMAScript Proxy 不变量守卫
// =========================================================

test('8. 原生内置槽对象（Map / Date / RegExp）在 Proxy 下调用不触发 Illegal invocation', () => {
  const rawWindow = {
    cache: new Map([['token', 'abc']]),
    now: new Date(1700000000000),
    pattern: /^hello/i,
  };

  const win = watchEnv(rawWindow, 'window', { silent: true });

  // Map 内部槽 getter(size) 与方法(get/set) 均正常工作，且链式 set 保持同一代理引用
  assert.equal(win.cache.size, 1);
  assert.equal(win.cache.get('token'), 'abc');
  assert.equal(win.cache.set('k2', 'v2') === win.cache, true);
  assert.equal(win.cache.size, 2);

  // Date & RegExp 内部槽方法不崩溃
  assert.equal(win.now.getTime(), 1700000000000);
  assert.equal(win.pattern.test('HELLO_WORLD'), true);
});

test('9. 不可配置只读对象属性遵守 Proxy Invariant Guard，绝不抛出 TypeError', () => {
  const frozenSub = Object.freeze({ version: '1.0' });
  const rawWindow = {};
  Object.defineProperty(rawWindow, 'FIXED_CFG', {
    value: frozenSub,
    writable: false,
    configurable: false,
    enumerable: true,
  });

  const win = watchEnv(rawWindow, 'window', { silent: true });
  assert.equal(win.FIXED_CFG, frozenSub);
  assert.equal(win.FIXED_CFG.version, '1.0');
});

// =========================================================
// 五、 全陷阱探测（in / delete / ownKeys / descriptor / construct）与降噪报告
// =========================================================

test('10. 捕获 in 运算符缺失探测、写操作、删除与反侦察探针计数', () => {
  const rawWindow = {
    navigator: { webdriver: false },
    tempFlag: 1,
  };

  const watcher = createEnvWatcher(rawWindow, 'window', { silent: true });
  const win = watcher.proxy;

  assert.equal('webdriver' in win.navigator, true);
  assert.equal('__webdriver_evaluate' in win.navigator, false);
  assert.equal('chrome' in win, false);

  win.customMark = 'ok';
  delete win.tempFlag;
  Object.keys(win.navigator);
  Object.getOwnPropertyDescriptor(win.navigator, 'webdriver');
  Object.getPrototypeOf(win.navigator);

  const report = watcher.getReport();
  assert.equal(report.missingPaths.includes('window.navigator.__webdriver_evaluate'), true);
  assert.equal(report.missingPaths.includes('window.chrome'), true);
  assert.equal(report.writes['window.customMark'].count, 1);
  assert.equal(report.probes.ownKeys >= 1, true);
  assert.equal(report.probes.getOwnPropertyDescriptor >= 1, true);
  assert.equal(report.probes.getPrototypeOf >= 1, true);
  assert.equal(report.probes.deleteProperty, 1);
});

test('11. construct 陷阱支持对代理构造器执行 new 并监控实例', () => {
  class FakeXMLHttpRequest {
    constructor() {
      this.readyState = 0;
    }
  }
  const rawWindow = { XMLHttpRequest: FakeXMLHttpRequest };
  const watcher = createEnvWatcher(rawWindow, 'window', { silent: true });

  const xhr = new watcher.proxy.XMLHttpRequest();
  assert.equal(xhr instanceof FakeXMLHttpRequest, true);
  assert.equal(xhr.readyState, 0);
  void xhr.responseText;

  const report = watcher.getReport();
  assert.equal(report.calls['new window.XMLHttpRequest'].count, 1);
  assert.equal(report.missingPaths.includes('new window.XMLHttpRequest().responseText'), true);
});

test('12. 噪音过滤（ignoreProps / ignorePaths / dedupe / onlyMissing）与 getEnvReport', () => {
  const logs = [];
  const rawWindow = {
    _internal: { a: 1 },
    navigator: { userAgent: 'Chrome' },
  };

  const win = watchEnv(rawWindow, 'window', {
    onlyMissing: true,
    dedupe: true,
    ignoreProps: ['ignoredNoise'],
    ignorePaths: [/^window\._internal/],
    logger: (msg) => logs.push(msg),
  });

  // 正常读取：onlyMissing=true 不输出日志
  void win.navigator.userAgent;
  // 被忽略属性与被忽略路径：不输出日志、不入缺失报告
  void win.ignoredNoise;
  void win._internal.missingSecret;
  // 同一缺失属性连读 3 次：日志去重只打 1 条，但报告准确计数为 3
  void win.navigator.plugins;
  void win.navigator.plugins;
  void win.navigator.plugins;

  assert.equal(logs.length, 1);
  assert.equal(logs[0].includes('window.navigator.plugins'), true);

  const report = getEnvReport(win);
  assert.deepEqual(report.missingPaths, ['window.navigator.plugins']);
  assert.equal(report.missing[0].count, 3);
  assert.equal(report.summary.totalMissingHits, 3);
});

test('13. resetReport 清空历史统计与去重缓存', () => {
  const logs = [];
  const watcher = createEnvWatcher({}, 'window', {
    onlyMissing: true,
    dedupe: true,
    logger: (msg) => logs.push(msg),
  });

  void watcher.proxy.foo;
  assert.equal(logs.length, 1);
  assert.equal(watcher.getReport().summary.uniqueMissing, 1);

  watcher.resetReport();
  assert.equal(watcher.getReport().summary.uniqueMissing, 0);

  void watcher.proxy.foo;
  assert.equal(logs.length, 2, 'resetReport 后去重缓存应清空，允许再次输出');
});
