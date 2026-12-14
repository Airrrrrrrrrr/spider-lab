# W3 任务执行卡：标准化浏览器 Hook 武器库 + `env_proxy.js` 升级重构

- **起止周次**：第 3 周（2026-11-30 起）
- **所属阶段**：第一阶段（W1–W3）破冰唤醒与工程底座重塑收官 · **L3 Web 逆向核心基本功**
- **节奏约定**：工作日每晚 **30 分钟微任务**（低阻力沉淀标准化浏览器 Hook 脚本 + 笔记）+ 周末 **半天 3~4 小时深度实战**（`env_proxy.js` v2 重构与全链路自动化对抗测试）
- **核心目标**：
  1. 告别每次逆向临时百度/手敲粗糙 Hook 代码的碎片化状态，在 `tools/browser_hooks/` 建立一套**零依赖、双端通用（Chrome Snippets / Tampermonkey `@run-at document-start`）、自带防反侦察隐身与运行期开关**的标准化 Hook 武器库；
  2. 彻底修复 W1 热身版 `sign_service/sandbox/env_proxy.js` 的 6 项实战隐患（`WeakSet` 引用失配、原型链方法 `Illegal invocation`、`Object.getOwnPropertySymbols` 暴露 Symbol 痕迹、只读不可配置属性 Proxy 不变量崩溃、高频噪音刷屏、缺失属性缺乏结构化诊断导出），将其升级为可承接 W6 瑞数 / W7 JSVMP 的通用补环境底座。
- **工程与安全红线**：
  1. **只测公开靶场/本地沙箱**：所有 Hook 验证与补环境对抗实验一律在本地 Node 测试集或公开练习靶场运行，不针对任何真实业务站点留存敏感 Cookie、Token 或抓包私密数据。
  2. **隐身优先原则**：所有 Hook 与补环境函数默认使用私有 `WeakMap` 保护 `Function.prototype.toString`，禁止在目标函数上挂可被 `Object.getOwnPropertySymbols` / `Reflect.ownKeys` 扫出的自定义属性。
  3. **向后兼容**：`sign_service/sandbox/env_proxy.js` v2 必须保持对原有 `watchEnv` / `protectToString` / `installSafeToString` 导出接口的兼容，确保旧示例与后续 Fastify provider 平滑复用。

---

## 一、 W3 资产交付地图

| 模块分类 | 目标路径 | 交付形式 | 对应阶段 |
| :--- | :--- | :--- | :--- |
| **反调试 Hook（Day 1）** | `tools/browser_hooks/01_anti_debugger.js` | Snippets / 油猴通用脚本 + Node 自测脚本 | 平日 Day 1 |
| **Cookie & 网络层 Hook（Day 2）** | `tools/browser_hooks/02_cookie_network_hook.js` | `document.cookie` / XHR / Fetch 定位器 | 平日 Day 2 |
| **序列化 & 加密入口 Hook（Day 3）** | `tools/browser_hooks/03_json_crypto_hook.js` + `tampermonkey_loader.user.js` | `JSON` / `btoa` / `Storage` Hook + 油猴整合模板 | 平日 Day 3 |
| **L3 调试与 Hook 复盘笔记** | `docs/notes/w03_browser_hooks.md` | 原理拆解 + 隐身红线 + DevTools Logpoint 速查 | 平日 Day 1–3 |
| **补环境底座 v2 重构** | `sign_service/sandbox/env_proxy.js` | `WeakMap` 恒等代理 + 原型链监控 + `WeakMap` `toString` 隐身 + 结构化报告 | 周末实战 |
| **补环境对抗测试与试炼场** | `sign_service/tests/env_proxy.test.js` + `sign_service/sandbox/demo_env_proxy.js` | `node --test` 自动化单测（15+ 用例）+ 升级版 12 项高仿真风控检测试炼 | 周末实战 |
| **三分钟唤醒卡片** | `sign_service/sandbox/README.md` | 按 `docs/templates/recall_card.md` 沉淀复盘卡 | 周末收官 |

---

## 二、 平日微任务拆解（每晚 30 分钟）

### Day 1 微任务（已完成 ✅ · 2026-12-01）：过无限 `debugger` 标准化 Hook 与反侦察隐身
- [x] **脚本落盘**：创建 `tools/browser_hooks/01_anti_debugger.js`，覆盖 4 大高频无限 `debugger` 路径：
  1. `Function.prototype.constructor` 与全局 `Function`（拦 `(function(){}).constructor("debugger")()`、`new Function("de"+"bugger")` 等混淆动态构造）；
  2. `globalThis.eval`（拦 `eval("debugger")` 动态执行，同时提供显式开关规避直接 `eval` 作用域陷阱）；
  3. `setInterval` / `setTimeout`（同时处理字符串定时器和函数体含字面量 `debugger;` 的定时陷阱）；
  4. **隐身与热控**：基于闭包私有 `WeakMap` 保护 `Function.prototype.toString`（`getOwnPropertySymbols` 零残留），暴露 `globalThis.__YC_ANTI_DBG__` 控制台热插拔开关（`stats()` / `disable()` / `install()`）。
- [x] **本地自动化校验脚本**：创建 `tools/browser_hooks/verify_day1_anti_debugger.js`，在本地 Node 一键验证 5 类无限 `debugger` 拦截、正常业务函数不受影响及反 Hook 隐身检测全绿。
- [x] **笔记沉淀**：创建 `docs/notes/w03_browser_hooks.md`（第一部分：反调试 4 大触发链路、直接/间接 `eval` 陷阱、DevTools 组合拳）。
- [x] **动手打卡与费曼校准**：完成本地验证、油猴 `@match` / `@run-at document-start` 配置校准及 3 道费曼自检（掌握 `WrappedFunction.prototype` 继承链、`WeakMap` vs `Object.getOwnPropertySymbols` 隐身对比、直接/间接 `eval` 作用域切换）。

### Day 2 微任务（已完成 ✅ · 2026-12-01）：Cookie / Header / XHR & Fetch 网络层定位 Hook
- [x] **脚本落盘**：创建 `tools/browser_hooks/02_cookie_network_hook.js`：
  - `Object.defineProperty(Document.prototype, 'cookie', ...)` Hook（支持 `keyPattern` 过滤与 `watchCookie(pattern, breakOnHit)` 控制台一键布控，保留原生 `get cookie` / `set cookie` 描述符与 `WeakMap` 隐身）；
  - `XMLHttpRequest.prototype.open` / `setRequestHeader` / `send` Hook（使用私有 `WeakMap` 关联请求上下文，零污染 XHR 实例属性）；
  - `window.fetch` Hook（完整兼容 `Request` 对象、`Headers` 实例、普通对象、数组元组 4 种请求头形态）。
- [x] **本地自动化校验脚本**：创建 `tools/browser_hooks/verify_day2_cookie_network.js`，验证 Cookie/XHR/Fetch 拦截、隐身防检测及与 `01_anti_debugger.js` 的链式共存。
- [x] **笔记沉淀**：补全 `docs/notes/w03_browser_hooks.md` 第二部分，附控制台实战三板斧与 3 道费曼自检题。
- [x] **动手打卡与费曼校准**：完成 3 道费曼自检与 `[[FunctionLocation]]` / `Error.stack` 扩展指纹边界讨论，打通 `WeakMap` 跨场景复用思维。

### Day 3 微任务（已完成 ✅ · 2026-12-14）：JSON / 编码 / Storage Hook + 油猴统一入口 + Logpoint 速查
- [x] **脚本落盘**：
  - `tools/browser_hooks/03_json_crypto_hook.js`：`JSON.stringify` / `JSON.parse`（带防重入锁）、`btoa` / `atob`、`Storage.prototype.setItem` / `getItem` 标准化 Hook，支持与 Day 1 & Day 2 三脚本链式共存；
  - `tools/browser_hooks/tampermonkey_loader.user.js`：油猴 `@run-at document-start` + `@require file:///` 统一加载模板（改本地文件刷新页面即生效）。
- [x] **本地自动化校验脚本**：创建 `tools/browser_hooks/verify_day3_json_crypto.js`，验证 3 大数据通道拦截、防重入安全、三脚本链式共存隐身与卸载还原。
- [x] **无感调试速查**：在 `docs/notes/w03_browser_hooks.md` 补全第三部分「数据层 Hook 心法 + DevTools Logpoint（无感日志断点）与条件断点速查」，为 W7 JSVMP 插桩铺路。
- [x] **动手打卡与费曼校准**：完成 3 道费曼自检（明确 `stringify`/`parse` 卡加解密前后门、`inJsonHook` `try...finally` 防重入、DevTools Logpoint 零侵入且不暂停绕过 `Error.stack` 与时间差双重检测）。

---

## 三、 周末半天深度实战计划（已完成 ✅ · 2026-12-14）：`env_proxy.js` v2 升级重构

- **目标文件**：`sign_service/sandbox/env_proxy.js`
- **测试文件**：`sign_service/tests/env_proxy.test.js`（使用 Node.js 20+ 内置 `node:test` + `node:assert/strict`，零额外 npm 依赖）

### 1. 逐项攻克 W1 热身版暴露的 6 大核心缺陷 ✅
1. **`WeakMap` 双向缓存修复循环引用与恒等性（解决 W1 伏笔）** ✅：
   - 替换 v1 的 `WeakSet`，建立 `rawToProxy` 与 `PROXY_TO_RAW` 两个 `WeakMap`；
   - `window.self === window`、`window.top === window`、`win.navigator === win.navigator` 严格为 `true`，且提供 `isProxy` / `unwrapProxy`。
2. **原型链递归监控与全陷阱审计** ✅：
   - 补齐 `get` / `set` / `has` / `deleteProperty` / `ownKeys` / `getOwnPropertyDescriptor` / `getPrototypeOf` / `apply` / `construct` 全陷阱；
   - 区分 `own` / `proto` / `missing` 来源，并对 `createElement().getContext()` 等返回值自动续挂追踪；
   - 针对 `Map`/`Date`/`RegExp` 原生内部槽自动解包 `PROXY_TO_RAW` 兜底规避 `Illegal invocation`。
3. **ECMAScript Proxy 不变量保护（Invariant Guard）** ✅：
   - 在 `get` 陷阱检查 `Object.getOwnPropertyDescriptor(t, prop)`，对 `configurable: false && writable: false` 属性原样返回 `val`，杜绝 V8 抛 `TypeError: 'get' on proxy`；对 `prototype`/`constructor` 透传原引用保持 `instanceof` 一致。
4. **`Function.prototype.toString` 隐身机制彻底升级** ✅：
   - 彻底弃用在函数上贴 `Symbol` 属性，改用模块私有 `WeakMap` 存储伪装源码并支持 Proxy 穿透查询；
   - 新增 `makeNativeFunction`（简写方法无 `.prototype` 不可 `new`，支持 `constructible: true`）与 `protectGetter`（对齐 Chrome 原生 `get/set xxx`）。
5. **噪音过滤升级 + 结构化缺失审计报告** ✅：
   - 支持 `ignoreProps` / `ignorePaths` / `onlyMissing` / `dedupe` / `logger` 注入；
   - 新增 `createEnvWatcher`（`getReport()` / `resetReport()` / `printReport()`）与兼容 `watchEnv` 的 `getEnvReport(proxy)`。
6. **对抗级测试验收与试炼场升级** ✅：
   - 在 `sign_service/tests/env_proxy.test.js` 编写 13 组自动化对抗用例并在 `sign_service/package.json` 添加 `"test": "node --test \"tests/*.test.js\""`；
   - 升级 `sign_service/sandbox/demo_env_proxy.js` 为 12 项高仿真风控检测试炼场；
   - 补齐 `sign_service/sandbox/README.md`「三分钟唤醒卡片」，并同步更新 `docs/roadmap.md` 与 `README.md`。

---

## 四、 验收标准（Definition of Done）

- [x] `tools/browser_hooks/` 下 3 个核心 Hook 脚本 + 油猴统一入口模板齐全，且自带 `WeakMap` 隐身与热控开关；
- [ ] 本地运行 `npm --prefix sign_service test` 全部绿灯（0 failed）；
- [ ] 本地运行 `node sign_service/sandbox/demo_env_proxy.js` 12/12 全项通过；
- [ ] 本地运行 `uv run pytest` 与 `uv run ruff check .` 保持 100% 绿灯无回归；
- [x] `docs/notes/w03_browser_hooks.md` 与 `sign_service/sandbox/README.md` 沉淀完毕（待本地验收绿灯后提交 Git Commit）。
