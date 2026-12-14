# 「三分钟唤醒卡片」：W3 浏览器 Hook 武器库 + `env_proxy.js` v2 补环境底座

## 1. 目标概览
- **模块路径**：`tools/browser_hooks/`（浏览器逆向定位武器库）+ `sign_service/sandbox/env_proxy.js`（Node.js 通用补环境监控与隐身底座）
- **技术标签**：`[Anti-Debugger / Cookie&XHR&Fetch Hook / JSON&Storage Hook / DevTools Logpoint / Proxy WeakMap / Prototype Chain / Native toString Stealth]`
- **复盘日期**：`2026-12-14`

## 2. 核心设计一句话识别
- **浏览器侧定位三件套（`tools/browser_hooks/`）**：
  - `01_anti_debugger.js`（反调试：`Function` / `AsyncFunction` / `eval` / 定时器）
  - `02_cookie_network_hook.js`（网络出口：`Document.prototype.cookie` / XHR `WeakMap` 零污染 / `fetch` 4 形态 Headers）
  - `03_json_crypto_hook.js`（数据层：`JSON.stringify` 防重入锁 / `JSON.parse` / `btoa`&`atob` / `Storage.prototype`）
  - 统一由 `tampermonkey_loader.user.js` 通过 `@run-at document-start` + `@require file:///` 本地热加载，三层 `WeakMap` `toString` 链式共存零冲突。
- **Node 补环境底座 v2（`sign_service/sandbox/env_proxy.js`）**：
  - **`WeakMap` 双向缓存**：`rawToProxy` + `PROXY_TO_RAW` 保证 `window.self === window`、`window.navigator === window.navigator` 引用恒等与零循环套壳；
  - **原型链全陷阱审计 + 返回值自动续挂**：覆盖 `get/set/has/deleteProperty/ownKeys/getOwnPropertyDescriptor/getPrototypeOf/apply/construct`，区分 `own / proto / missing`，并对 `createElement().getContext()` 等返回值自动续挂追踪；
  - **零 Symbol 原生隐身**：私有 `WeakMap` 替代 `Symbol` 属性，`Object.getOwnPropertySymbols` 全空；`makeNativeFunction` / `protectGetter` 用对象简写方法还原 Chrome 原生**无 `.prototype`、不可 `new`、`get/set xxx`**特征，且支持 Proxy 穿透查询 `toString()`。

## 3. 最快切入路径（5 行以内）
1. 浏览器过反调试 + 定位入口：加载 `tampermonkey_loader.user.js`，在控制台调用 `__YC_NET_HOOK__.watchHeader(/^x-s$/i, true)` 或 `__YC_DATA_HOOK__.watchParse(/items/i, true)`；
2. 遇到扫 `Error.stack`（`chrome-extension://`）或时间差检测的强风控：切 **DevTools Logpoint**（零侵入、不暂停）或 **Local Overrides**；
3. 抠出算法/VMP 进 Node 后，用 `const watcher = createEnvWatcher(rawWindow, 'window', { onlyMissing: true })` 跑一遍；
4. 调用 `watcher.printReport()` 直接按 `missing` 清单逐条用 `protectGetter` / `makeNativeFunction` 补齐原型链骨架；
5. 全部 `missing` 归零后，切换 `{ silent: true }` 接入 `sign_service/providers/` 常驻服务。

## 4. 核心坑点速查
- **Proxy 不变量守卫**：访问 `configurable: false && writable: false` 数据属性时 `get` 必须原样返回 `val`，不可包 Proxy 否则 V8 抛 `TypeError`。
- **内部槽方法 `Illegal invocation`**：`Map`/`Date`/`RegExp` 在 Proxy 上调用若 `receiver` 为 Proxy 会报 `incompatible receiver`，`env_proxy.js` v2 在 `get`/`set`/`apply` 中自动解包 `PROXY_TO_RAW` 重试。
- **`instanceof` 与 `constructor` 一致性**：`PASSTHROUGH_IDENTITY_PROPS` 对 `prototype` 与 `constructor` 保持原引用，`getPrototypeOf` 返回真实原型，确保 `win.navigator instanceof win.Navigator === true`。

## 5. 本地一键复现命令
```powershell
# 1. 运行 env_proxy.js v2 自动化对抗测试套件（13 组核心用例）
npm --prefix sign_service test

# 2. 运行 12 项高仿真风控试炼场
node sign_service/sandbox/demo_env_proxy.js

# 3. 依次校验浏览器 Hook 武器库 Day 1~3 本地测试
node tools/browser_hooks/verify_day1_anti_debugger.js
node tools/browser_hooks/verify_day2_cookie_network.js
node tools/browser_hooks/verify_day3_json_crypto.js
```
