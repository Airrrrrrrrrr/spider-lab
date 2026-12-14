/**
 * W3 升级版补环境对抗试炼场：env_proxy.js v2（12 项高仿真风控检测）
 *
 * 运行命令（在 D:\spider 根目录执行）：
 *   node sign_service/sandbox/demo_env_proxy.js
 *
 * 相比 W1 热身版（6 项基础检查），本试炼场升级至 12 项贴近瑞数 / 小红书 / 抖音 JSVMP 的真实对抗检测：
 *   1~4. 基础指纹与原型链（Navigator / Document 原型属性 + instanceof + constructor）
 *   5~6. WeakMap 引用恒等性（window.self === window / window.top === window / 重复读取一致性）
 *   7~9. 深度反侦察（toString 伪装 + Proxy 穿透 + 零 Symbol 痕迹 + 原生方法无 .prototype 不可 new）
 *  10~12. 复杂宿主行为（Map/Date 内部槽免 Illegal invocation + 不可配置属性不变量 + Canvas 返回值递归追踪）
 */

'use strict';

const {
  createEnvWatcher,
  makeNativeFunction,
  protectGetter,
} = require('./env_proxy');

// =========================================================
// 第一部分：按真实浏览器原型链搭建微型宿主骨架
// =========================================================
class Navigator {}
protectGetter(Navigator.prototype, 'userAgent', function () {
  return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
});
protectGetter(Navigator.prototype, 'webdriver', function () {
  return false;
});
protectGetter(Navigator.prototype, 'plugins', function () {
  return [{ name: 'Chrome PDF Plugin' }, { name: 'Chromium PDF Plugin' }];
});

class Document {}
let cookieStore = 'session_id=demo_123';
protectGetter(
  Document.prototype,
  'cookie',
  function () {
    return cookieStore;
  },
  function (v) {
    cookieStore = String(v);
  }
);
Document.prototype.createElement = makeNativeFunction('createElement', 1, function (tag) {
  const upper = String(tag).toUpperCase();
  return {
    tagName: upper,
    getContext: makeNativeFunction('getContext', 1, function (ctxType) {
      if (ctxType === '2d') {
        return {
          fillText: makeNativeFunction('fillText', 3, () => undefined),
          canvas: { toDataURL: makeNativeFunction('toDataURL', 0, () => 'data:image/png;base64,demo') },
        };
      }
      return null;
    }),
  };
});

const rawWindow = {
  Navigator,
  Document,
  navigator: new Navigator(),
  document: new Document(),
  screen: {
    width: 1920,
    height: 1080,
    colorDepth: 24,
  },
  atob: makeNativeFunction('atob', 1, (b64) => Buffer.from(b64, 'base64').toString('utf8')),
  _sessionCache: new Map([['seed', 'ok']]),
  _bootTime: new Date(1733020800000),
};

// 模拟真实浏览器的全局循环引用与不可配置只读常量
rawWindow.window = rawWindow;
rawWindow.self = rawWindow;
rawWindow.top = rawWindow;
Object.defineProperty(rawWindow, 'ORIGIN_META', {
  value: Object.freeze({ host: 'demo.spiderlab.local' }),
  writable: false,
  configurable: false,
  enumerable: true,
});

// 挂载 v2 审计监控代理
const watcher = createEnvWatcher(rawWindow, 'window', {
  onlyMissing: true,
  dedupe: true,
  ignoreProps: ['prototype'],
});
const proxyWindow = watcher.proxy;

// =========================================================
// 第二部分：12 项高仿真风控检测脚本
// =========================================================
function runAntiBotSuite(win) {
  const results = [];
  const nav = win.navigator;
  const doc = win.document;

  results.push({
    name: '1. Navigator 原型属性（userAgent / webdriver / plugins）',
    pass:
      typeof nav.userAgent === 'string' &&
      nav.userAgent.includes('Chrome') &&
      nav.webdriver === false &&
      Array.isArray(nav.plugins) &&
      nav.plugins.length > 0,
  });

  results.push({
    name: '2. 屏幕指纹（screen.width / height）',
    pass: Boolean(win.screen && win.screen.width >= 1024 && win.screen.height >= 768),
  });

  results.push({
    name: '3. 原型链身份（instanceof 与 constructor 一致）',
    pass:
      nav instanceof win.Navigator &&
      doc instanceof win.Document &&
      nav.constructor === Navigator &&
      doc.constructor === Document,
  });

  const cookieDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
  results.push({
    name: '4. Document.prototype.cookie 描述符对齐 Chrome 原生特征',
    pass:
      Boolean(cookieDesc) &&
      cookieDesc.get.toString() === 'function get cookie() { [native code] }' &&
      cookieDesc.set.toString() === 'function set cookie() { [native code] }' &&
      !('prototype' in cookieDesc.get),
  });

  results.push({
    name: '5. WeakMap 双向缓存：window.self === window.top === window',
    pass: win.self === win && win.window === win && win.self.top === win,
  });

  results.push({
    name: '6. 重复访问同一子对象引用恒等（win.navigator === win.navigator）',
    pass: win.navigator === nav && win.document === doc,
  });

  results.push({
    name: '7. Proxy 穿透伪装：createElement / atob 与 toString 自检',
    pass:
      doc.createElement.toString() === 'function createElement() { [native code] }' &&
      win.atob.toString() === 'function atob() { [native code] }' &&
      win.atob('aGVsbG8=') === 'hello' &&
      Function.prototype.toString.toString() === 'function toString() { [native code] }',
  });

  results.push({
    name: '8. 零 Symbol 痕迹反侦察（Object.getOwnPropertySymbols 全空）',
    pass:
      Object.getOwnPropertySymbols(doc.createElement).length === 0 &&
      Object.getOwnPropertySymbols(win.atob).length === 0 &&
      Object.getOwnPropertySymbols(Function.prototype.toString).length === 0,
  });

  let atobConstructThrew = false;
  try {
    // 真实浏览器原生方法不可 new
    // eslint-disable-next-line no-new
    new win.atob('aGVsbG8=');
  } catch (err) {
    atobConstructThrew = err instanceof TypeError;
  }
  results.push({
    name: '9. 原生方法无 .prototype 且不可被 new 构造',
    pass: !('prototype' in win.atob) && !('prototype' in Function.prototype.toString) && atobConstructThrew,
  });

  results.push({
    name: '10. 原生内部槽对象（Map / Date）免 Illegal invocation',
    pass: win._sessionCache.get('seed') === 'ok' && win._bootTime.getTime() === 1733020800000,
  });

  results.push({
    name: '11. 不可配置只读属性遵守 Proxy 不变量（不崩溃）',
    pass: win.ORIGIN_META.host === 'demo.spiderlab.local',
  });

  const canvas = doc.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.fillText('spider-lab', 10, 10);
  const dataUrl = ctx.canvas.toDataURL();
  results.push({
    name: '12. Canvas 返回值链式调用正常且全程纳入递归监控',
    pass: canvas.tagName === 'CANVAS' && dataUrl.startsWith('data:image/png;base64,'),
  });

  // 演示：风控写入状态 + 触发一次故意探测（看看缺失报告能否精准抓到）
  win._anti_bot_done = true;

  return results;
}

// =========================================================
// 第三部分：运行、打印检测结果与结构化审计摘要
// =========================================================
console.log('=== [1] Proxy v2 环境缺失告警日志（onlyMissing: true） ===');
const checks = runAntiBotSuite(proxyWindow);

console.log('\n=== [2] 12 项高仿真风控试炼场报告 ===');
let passed = 0;
for (const item of checks) {
  if (item.pass) passed += 1;
  console.log(`${item.pass ? '✅' : '❌'} ${item.name}`);
}

console.log(`\n总计通过: ${passed} / ${checks.length}`);
watcher.printReport();

if (passed !== checks.length) {
  process.exitCode = 1;
}
