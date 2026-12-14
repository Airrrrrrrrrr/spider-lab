// ==UserScript==
// @name         Spider Lab — 标准化逆向 Hook 武器库入口
// @namespace    https://github.com/Airrrrrrrrrr/spider
// @version      1.0.0
// @description  按站点统一加载 Day 1~3 反调试 / Cookie&网络层 / JSON&编码&存储 Hook（document-start 零沙箱隔离）
// @author       SpiderLab
// @match        https://spa6.scrape.center/*
// @match        https://match.yuanrenxue.cn/*
// @run-at       document-start
// @grant        none
// @require      file:///D:/spider/tools/browser_hooks/01_anti_debugger.js
// @require      file:///D:/spider/tools/browser_hooks/02_cookie_network_hook.js
// @require      file:///D:/spider/tools/browser_hooks/03_json_crypto_hook.js
// ==/UserScript==

/**
 * 使用前必看（Chrome 一次性配置，配完后修改本地 JS 文件刷新页面直接生效，告别反复复制粘贴！）：
 *   1. 打开 chrome://extensions/ -> 找到 Tampermonkey「详情」；
 *   2. 开启「允许访问文件网址 (Allow access to file URLs)」；
 *   3. Chrome 120+ MV3 同时确认已开启「允许用户脚本 (Allow User Scripts)」；
 *   4. 把上方 @match 改成你当前正在调试的目标站点，不需要哪个模块就注释对应的 @require。
 */

(function configureSitePresets() {
  'use strict';

  const host = window.location.hostname;

  // 示例 1：Scrape SPA6 练习站 —— 仅观察含 /api/movie 的请求与 token 参数
  if (host.includes('spa6.scrape.center')) {
    if (window.__YC_NET_HOOK__) {
      window.__YC_NET_HOOK__.watchUrl('/api/movie', false);
    }
    return;
  }

  // 示例 2：通用首屏快速布控模板（按需取消注释，第二个参数 true 表示命中立即 debugger 断住）
  // if (window.__YC_NET_HOOK__) {
  //   window.__YC_NET_HOOK__.watchCookie(/FSSBBIl|a1|__ac_signature/i, true);
  //   window.__YC_NET_HOOK__.watchHeader(/^x-s$|^x-t$|sign/i, true);
  // }
  // if (window.__YC_DATA_HOOK__) {
  //   window.__YC_DATA_HOOK__.watchStringify(/keyword|page|sign/i, false);
  //   window.__YC_DATA_HOOK__.watchParse(/records|items/i, false);
  //   window.__YC_DATA_HOOK__.watchStorage(/token|fp|webId/i, false);
  // }
})();
