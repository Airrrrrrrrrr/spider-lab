/**
 * [W3 Day 1] 本地零依赖验证脚本：校验 01_anti_debugger.js 拦截能力与隐身防检测
 *
 * 运行命令（在 D:\spider 根目录执行）：
 *   node tools/browser_hooks/verify_day1_anti_debugger.js
 */

'use strict';

const assert = require('node:assert/strict');

// 注入 Day 1 反调试 Hook
require('./01_anti_debugger');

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

  // 1. 经典 (function(){}).constructor('de' + 'bugger')() 拦截
  await runCase('1. 拦截 constructor("de"+"bugger") 动态构造', () => {
    const trapFn = (function () {}).constructor('de' + 'bugger; return 100;');
    assert.equal(trapFn(), 100);
    assert.equal(trapFn.toString().includes('debugger'), false, '函数体不应残留 debugger');
  });

  // 2. new Function 多参数正常业务透传 + 仅剥离 debugger
  await runCase('2. 拦截 new Function 多参数并保留业务返回值', () => {
    const addFn = new Function('a', 'b', 'debugger; return a + b;');
    assert.equal(addFn(19, 23), 42);
    assert.equal(addFn.toString().includes('debugger'), false);

    // 正常标识符 debuggerMode 不得被误伤
    const safeFn = new Function('const debuggerMode = 99; return debuggerMode;');
    assert.equal(safeFn(), 99);
  });

  // 3. AsyncFunction.prototype.constructor 绕过变体拦截
  await runCase('3. 拦截 AsyncFunction constructor 变体', async () => {
    const asyncTrap = (async function () {}).constructor('debugger; return "ok";');
    assert.equal(asyncTrap.toString().includes('debugger'), false);
    assert.equal(await asyncTrap(), 'ok');
  });

  // 4. eval("debugger; ...") 拦截
  await runCase('4. 拦截 eval("debugger; 7 * 6")', () => {
    const val = eval('debugger; 7 * 6');
    assert.equal(val, 42);
    const stats = globalThis.__YC_ANTI_DBG__.stats();
    assert.ok((stats.byType.eval || 0) >= 1, '应记录 eval 命中');
  });

  // 5. setInterval / setTimeout 拦截（字符串陷阱 & 函数体陷阱），同时放行正常定时器
  await runCase('5. 拦截定时器 debugger 陷阱且不误伤正常定时器', async () => {
    const idStr = setInterval('debugger;', 50);
    assert.equal(idStr, 0, '纯 debugger 字符串定时器应被直接拦截返回 0');

    let trapExecuted = false;
    const idFn = setInterval(function antiDebugLoop() {
      debugger;
      trapExecuted = true;
    }, 10);
    assert.equal(idFn, 0, '含字面量 debugger 的定时器回调应被拦截');

    let normalExecuted = false;
    await new Promise((resolve) => {
      setTimeout(() => {
        normalExecuted = true;
        resolve();
      }, 25);
    });
    assert.equal(normalExecuted, true, '正常业务逻辑 setTimeout 必须按时执行');
    assert.equal(trapExecuted, false, '被拦截的定时器回调不应执行');
  });

  // 6. 防反侦察隐身检查（toString / Symbol / 原型链 / length / name / 错误语义）
  await runCase('6. 反侦察隐身检测（WeakMap toString + 零 Symbol 痕迹 + 原型一致）', () => {
    assert.equal(Function.toString(), 'function Function() { [native code] }');
    assert.equal(Function.prototype.constructor.toString(), 'function Function() { [native code] }');
    assert.equal(Function.prototype.toString.toString(), 'function toString() { [native code] }');
    assert.equal(setInterval.toString(), 'function setInterval() { [native code] }');
    assert.equal(setTimeout.toString(), 'function setTimeout() { [native code] }');
    assert.equal(eval.toString(), 'function eval() { [native code] }');

    assert.equal(Object.getOwnPropertySymbols(Function).length, 0, 'Function 上不得残留自定义 Symbol');
    assert.equal(Object.getOwnPropertySymbols(Function.prototype.toString).length, 0, 'toString 上不得残留 Symbol');
    assert.equal((function () {}).constructor === Function, true);
    assert.equal((() => {}) instanceof Function, true);
    assert.equal(Function.name, 'Function');
    assert.equal(Function.length, 1);
    assert.equal(eval.name, 'eval');
    assert.equal(eval.length, 1);

    assert.throws(() => Function.prototype.toString.call(123), TypeError);
    assert.equal(Object.keys(globalThis).includes('__YC_ANTI_DBG__'), false, '控制对象应对 Object.keys 不可枚举');
  });

  // 7. 卸载还原检查
  await runCase('7. uninstall() 可完整恢复原生 API', () => {
    const beforeStats = globalThis.__YC_ANTI_DBG__.stats();
    assert.ok(beforeStats.totalHits >= 6, `预期命中 >= 6，实测 ${beforeStats.totalHits}`);

    globalThis.__YC_ANTI_DBG__.uninstall();
    const rawFn = new Function('debugger; return 1;');
    assert.equal(rawFn.toString().includes('debugger'), true, '卸载后应恢复原生 Function 行为');
  });

  console.log('\n=== W3 Day 1 反调试 Hook 本地验证报告 ===');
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
