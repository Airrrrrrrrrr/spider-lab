/**
 * [W3 Day 3] 本地零依赖验证脚本：校验 03_json_crypto_hook.js 及 Day 1~3 三脚本链式共存
 *
 * 运行命令（在 D:\spider 根目录执行）：
 *   node tools/browser_hooks/verify_day3_json_crypto.js
 */

'use strict';

const assert = require('node:assert/strict');

// =========================================================
// 1. 构造轻量浏览器 DOM / XHR / Fetch / Storage 宿主（纯离线）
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
    open() {}
    setRequestHeader() {}
    send() {}
  }

  class MockStorage {
    constructor() {
      this._map = new Map();
    }
    setItem(k, v) {
      this._map.set(String(k), String(v));
    }
    getItem(k) {
      const key = String(k);
      return this._map.has(key) ? this._map.get(key) : null;
    }
  }

  globalThis.Document = MockDocument;
  globalThis.document = new MockDocument();
  globalThis.XMLHttpRequest = MockXMLHttpRequest;
  globalThis.fetch = async () => ({ status: 200, ok: true });
  globalThis.Storage = MockStorage;
  globalThis.localStorage = new MockStorage();
  globalThis.sessionStorage = new MockStorage();
}

setupMockBrowserGlobals();

// 按油猴入口顺序同时加载 Day 1 + Day 2 + Day 3，验证三层链式共存！
require('./01_anti_debugger');
require('./02_cookie_network_hook');
require('./03_json_crypto_hook');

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

  // 1. JSON.stringify & JSON.parse 精准过滤 + 参数完整透传
  await runCase('1. JSON.stringify 与 JSON.parse 关键字命中且不破坏原返回值', () => {
    globalThis.__YC_DATA_HOOK__.resetStats();
    globalThis.__YC_DATA_HOOK__.watchStringify(/keyword|sign_payload/i, false);
    globalThis.__YC_DATA_HOOK__.watchParse(/decrypted_items/i, false);

    // 噪音数据：不应命中
    const noiseStr = JSON.stringify({ theme: 'light', ok: true });
    assert.equal(noiseStr, '{"theme":"light","ok":true}');
    JSON.parse('{"ping":1}');

    // 目标待签名明文：命中 stringify，且保留 space=2 格式化参数
    const payloadStr = JSON.stringify({ keyword: 'spider', page: 2 }, null, 2);
    assert.equal(payloadStr.includes('\n  "keyword": "spider"'), true);

    // 目标解密响应 JSON：命中 parse，且保留 reviver 参数
    const parsed = JSON.parse('{"decrypted_items":[1,2],"count":2}', (k, v) =>
      k === 'count' ? v * 10 : v
    );
    assert.deepEqual(parsed, { decrypted_items: [1, 2], count: 20 });

    const stats = globalThis.__YC_DATA_HOOK__.stats();
    assert.equal(stats.byChannel.json_stringify, 1);
    assert.equal(stats.byChannel.json_parse, 1);
  });

  // 2. btoa / atob 编解码拦截（明文或密文命中皆可捕获）
  await runCase('2. btoa / atob 按明文或密文特征精准拦截', () => {
    globalThis.__YC_DATA_HOOK__.resetStats();
    globalThis.__YC_DATA_HOOK__.clearFilters();
    globalThis.__YC_DATA_HOOK__.watchCodec(/secret_token|c2VjcmV0/i, false);

    assert.equal(btoa('hello'), 'aGVsbG8='); // 不命中
    const encoded = btoa('secret_token=42');
    const decoded = atob(encoded);
    assert.equal(decoded, 'secret_token=42');

    const stats = globalThis.__YC_DATA_HOOK__.stats();
    assert.equal(stats.byChannel.btoa, 1);
    assert.equal(stats.byChannel.atob, 1);
  });

  // 3. Storage.prototype.setItem 拦截并准确区分 localStorage / sessionStorage
  await runCase('3. Storage Hook 区分 localStorage / sessionStorage 并按规则过滤', () => {
    globalThis.__YC_DATA_HOOK__.resetStats();
    globalThis.__YC_DATA_HOOK__.clearFilters();
    globalThis.__YC_DATA_HOOK__.watchStorage(/webId|device_fp/i, false);

    localStorage.setItem('ui_lang', 'zh-CN'); // 噪音，不命中
    localStorage.setItem('webId', 'wid_888');
    sessionStorage.setItem('device_fp', 'fp_999');

    assert.equal(localStorage.getItem('webId'), 'wid_888');
    assert.equal(sessionStorage.getItem('device_fp'), 'fp_999');

    const stats = globalThis.__YC_DATA_HOOK__.stats();
    assert.equal(stats.byChannel.storage_set, 2);
    assert.equal(stats.recent[0].storage, 'localStorage');
    assert.equal(stats.recent[1].storage, 'sessionStorage');
  });

  // 4. 三脚本（Day 1 + Day 2 + Day 3）链式隐身共存检测
  await runCase('4. Day 1 + Day 2 + Day 3 三层链式共存与零 Symbol 隐身', () => {
    // Day 3 API
    assert.equal(JSON.stringify.toString(), 'function stringify() { [native code] }');
    assert.equal(JSON.parse.toString(), 'function parse() { [native code] }');
    assert.equal(btoa.toString(), 'function btoa() { [native code] }');
    assert.equal(atob.toString(), 'function atob() { [native code] }');
    assert.equal(Storage.prototype.setItem.toString(), 'function setItem() { [native code] }');

    // Day 2 API（经由 Day 3 向上委托到 Day 2）
    assert.equal(fetch.toString(), 'function fetch() { [native code] }');
    assert.equal(
      XMLHttpRequest.prototype.setRequestHeader.toString(),
      'function setRequestHeader() { [native code] }'
    );

    // Day 1 API（经由 Day 3 -> Day 2 -> Day 1 穿透委托）
    assert.equal(Function.toString(), 'function Function() { [native code] }');
    assert.equal(setInterval.toString(), 'function setInterval() { [native code] }');

    // 自检与零 Symbol
    assert.equal(Function.prototype.toString.toString(), 'function toString() { [native code] }');
    assert.equal(Object.getOwnPropertySymbols(JSON.stringify).length, 0);
    assert.equal(Object.getOwnPropertySymbols(Storage.prototype.setItem).length, 0);
    assert.equal(Object.getOwnPropertySymbols(Function.prototype.toString).length, 0);
    assert.equal(Object.keys(globalThis).includes('__YC_DATA_HOOK__'), false);
  });

  // 5. uninstall() 完整恢复原生 API
  await runCase('5. uninstall() 完整恢复原生 JSON / btoa / atob / Storage', () => {
    globalThis.__YC_DATA_HOOK__.resetStats();
    globalThis.__YC_DATA_HOOK__.watchJson('after_uninstall', false);
    globalThis.__YC_DATA_HOOK__.uninstall();

    JSON.stringify({ key: 'after_uninstall' });
    localStorage.setItem('after_uninstall', '1');

    const stats = globalThis.__YC_DATA_HOOK__.stats();
    assert.equal(stats.installed, false);
    assert.equal(stats.totalHits, 0, '卸载后不应再记录命中');
  });

  console.log('\n=== W3 Day 3 JSON / Codec / Storage Hook 本地验证报告 ===');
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
