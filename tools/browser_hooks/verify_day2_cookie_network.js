/**
 * [W3 Day 2] 本地零依赖验证脚本：校验 02_cookie_network_hook.js 拦截能力、隐身防检测及与 Day 1 共存
 *
 * 运行命令（在 D:\spider 根目录执行）：
 *   node tools/browser_hooks/verify_day2_cookie_network.js
 */

'use strict';

const assert = require('node:assert/strict');

// =========================================================
// 1. 构造轻量浏览器 DOM / XHR / Fetch 模拟宿主（纯离线零发包）
// =========================================================
function setupMockBrowserGlobals() {
  const cookieStore = [];
  class MockDocument {}
  Object.defineProperty(MockDocument.prototype, 'cookie', {
    get() {
      return cookieStore.join('; ');
    },
    set(val) {
      cookieStore.push(String(val));
    },
    enumerable: true,
    configurable: true,
  });

  class MockXMLHttpRequest {
    open(method, url) {
      this._origOpened = `${method} ${url}`;
    }
    setRequestHeader(k, v) {
      this._origLastHeader = `${k}: ${v}`;
    }
    send(body) {
      this._origSent = body;
    }
  }

  const fetchCalls = [];
  async function mockFetch(input, init) {
    fetchCalls.push({ input, init });
    return { status: 200, ok: true };
  }

  globalThis.Document = MockDocument;
  globalThis.document = new MockDocument();
  globalThis.XMLHttpRequest = MockXMLHttpRequest;
  globalThis.fetch = mockFetch;

  return { fetchCalls };
}

const { fetchCalls } = setupMockBrowserGlobals();

// 同时加载 Day 1 与 Day 2，验证二者 Function.prototype.toString 链式共存
require('./01_anti_debugger');
require('./02_cookie_network_hook');

async function main() {
  const results = [];

  async function runCase(name, fn) {
    try {
      await fn();
      results.push({ name, pass: true });
    } catch (err) {
      results.push({ name, pass: false, error: err && err.message ? err.message : String(err) });
    }
  }

  // 1. document.cookie setter 精准过滤（不开启 debugger 中断）
  await runCase('1. document.cookie Hook 按正则过滤命中并保留读写语义', () => {
    globalThis.__YC_NET_HOOK__.resetStats();
    globalThis.__YC_NET_HOOK__.watchCookie(/^(a1|FSSBBIl)/i, false);

    document.cookie = 'theme=dark';
    document.cookie = 'a1=1938a7c9f01; path=/';
    document.cookie = 'FSSBBIl1UgzbN7N80T=abc123; path=/';

    const stats = globalThis.__YC_NET_HOOK__.stats();
    assert.equal(stats.byChannel.cookie_set, 2, '应仅命中 a1 与 FSSBBIl 两条目标 Cookie');
    assert.equal(document.cookie.includes('a1=1938a7c9f01'), true, '真实 cookie 应正常写入可读');
    assert.equal(document.cookie.includes('theme=dark'), true, '未命中的普通 cookie 也必须正常写入');
  });

  // 2. XHR open & setRequestHeader 拦截 + 零实例属性污染
  await runCase('2. XHR Hook 精准捕获签名头且对 xhr 实例零属性污染', () => {
    globalThis.__YC_NET_HOOK__.resetStats();
    globalThis.__YC_NET_HOOK__.clearFilters();
    globalThis.__YC_NET_HOOK__.watchHeader(/^x-s$|^x-t$/i, false);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', 'https://api.example.com/v1/search');
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('X-s', 'XYS_demo_signature');
    xhr.setRequestHeader('X-t', '1733020800000');
    xhr.send('{"keyword":"spider"}');

    const stats = globalThis.__YC_NET_HOOK__.stats();
    assert.equal(stats.byChannel.xhr_header, 2, '应精准命中 X-s 与 X-t 两个签名头');
    assert.equal(stats.recent[0].url, 'https://api.example.com/v1/search');
    assert.equal(stats.recent[0].header, 'X-s');

    // 验证 Hook 自身未向 xhr 实例挂载 _url / _headers 等可检测属性
    const hookLeakKeys = Object.keys(xhr).filter((k) => !k.startsWith('_orig'));
    assert.deepEqual(hookLeakKeys, [], `XHR 实例不应被 Hook 挂载多余属性，发现: ${hookLeakKeys}`);
  });

  // 3. fetch 覆盖 3+1 种 Headers 传参形态（普通对象 / 数组元组 / Headers / Request）
  await runCase('3. fetch Hook 全覆盖普通对象、数组、Headers 实例与 Request 对象', async () => {
    globalThis.__YC_NET_HOOK__.resetStats();
    globalThis.__YC_NET_HOOK__.clearFilters();
    globalThis.__YC_NET_HOOK__.watchHeader(/^x-sign$/i, false);

    // 形态 A：普通对象 headers
    await fetch('https://api.example.com/a', {
      method: 'POST',
      headers: { 'X-Sign': 'sig_obj', Accept: 'application/json' },
    });

    // 形态 B：数组元组 headers
    await fetch('https://api.example.com/b', {
      headers: [
        ['x-sign', 'sig_tuple'],
        ['x-other', '1'],
      ],
    });

    // 形态 C：Headers 实例
    const h = new Headers();
    h.set('X-Sign', 'sig_headers_cls');
    await fetch('https://api.example.com/c', { headers: h });

    // 形态 D：Request 对象携带 headers
    const req = new Request('https://api.example.com/d', {
      method: 'POST',
      headers: { 'X-Sign': 'sig_request_obj' },
    });
    await fetch(req);

    // 对照组：不含 x-sign 的请求不应触发命中
    await fetch('https://api.example.com/noise', { headers: { Accept: '*/*' } });

    const stats = globalThis.__YC_NET_HOOK__.stats();
    assert.equal(stats.byChannel.fetch, 4, '4 种合法形态应全部精准命中，对照组不应误报');
    assert.equal(fetchCalls.length, 5, '底层原生 fetch 应收到全部 5 次请求透传');
  });

  // 4. URL + Header 联合过滤
  await runCase('4. watchUrl 与 watchHeader 联合过滤精准收窄目标接口', async () => {
    globalThis.__YC_NET_HOOK__.resetStats();
    globalThis.__YC_NET_HOOK__.clearFilters();
    globalThis.__YC_NET_HOOK__.watchUrl('/api/target', false);
    globalThis.__YC_NET_HOOK__.watchHeader(/^x-token$/i, false);

    await fetch('https://demo.site/api/other', { headers: { 'X-Token': 'skip' } });
    await fetch('https://demo.site/api/target?page=1', { headers: { 'X-Token': 'hit_me' } });

    const stats = globalThis.__YC_NET_HOOK__.stats();
    assert.equal(stats.byChannel.fetch, 1);
    assert.equal(stats.recent[0].matchedHeaders['X-Token'], 'hit_me');
  });

  // 5. 隐身检测 + 与 Day 1 链式共存验证
  await runCase('5. 隐身防检测（chrome 原生 getter/setter 特征 + 零 Symbol + 与 Day 1 共存）', () => {
    const cookieDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
    assert.equal(cookieDesc.get.toString(), 'function get cookie() { [native code] }');
    assert.equal(cookieDesc.set.toString(), 'function set cookie() { [native code] }');
    assert.equal(cookieDesc.get.name, 'get cookie');
    assert.equal(cookieDesc.set.name, 'set cookie');

    assert.equal(XMLHttpRequest.prototype.open.toString(), 'function open() { [native code] }');
    assert.equal(
      XMLHttpRequest.prototype.setRequestHeader.toString(),
      'function setRequestHeader() { [native code] }'
    );
    assert.equal(fetch.toString(), 'function fetch() { [native code] }');
    assert.equal(Function.prototype.toString.toString(), 'function toString() { [native code] }');

    // 验证 Day 1 的 Function 伪装未被 Day 2 覆盖破坏
    assert.equal(Function.toString(), 'function Function() { [native code] }');

    assert.equal(Object.getOwnPropertySymbols(cookieDesc.set).length, 0);
    assert.equal(Object.getOwnPropertySymbols(fetch).length, 0);
    assert.equal(Object.getOwnPropertySymbols(Function.prototype.toString).length, 0);
    assert.equal(Object.keys(globalThis).includes('__YC_NET_HOOK__'), false);
  });

  // 6. uninstall() 恢复原生 API
  await runCase('6. uninstall() 完整恢复原生 Cookie / XHR / Fetch', async () => {
    globalThis.__YC_NET_HOOK__.resetStats();
    globalThis.__YC_NET_HOOK__.clearFilters();
    globalThis.__YC_NET_HOOK__.uninstall();

    document.cookie = 'after_uninstall=1';
    await fetch('https://demo.site/after_uninstall', { headers: { 'X-Sign': 'nope' } });

    const stats = globalThis.__YC_NET_HOOK__.stats();
    assert.equal(stats.installed, false);
    assert.equal(stats.totalHits, 0, '卸载后不应再记录任何拦截命中');
  });

  console.log('\n=== W3 Day 2 Cookie / XHR / Fetch Hook 本地验证报告 ===');
  let passed = 0;
  for (const item of results) {
    if (item.pass) passed += 1;
    console.log(`${item.pass ? '✅' : '❌'} ${item.name}`);
    if (!item.pass) {
      console.log(`   ↳ 失败原因: ${item.error}`);
    }
  }
  console.log(`\n总计通过: ${passed} / ${results.length}`);

  if (passed !== results.length) {
    process.exitCode = 1;
  }
}

main();
