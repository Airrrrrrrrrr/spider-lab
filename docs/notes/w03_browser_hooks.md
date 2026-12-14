# W3 笔记：标准化浏览器 Hook 武器库与无感调试体系

- **所属阶段**：W3（第一阶段收官 · L3 Web 逆向核心基本功）
- **关联脚本**：`tools/browser_hooks/`（`01_anti_debugger.js` / `02_cookie_network_hook.js` / `03_json_crypto_hook.js` / `tampermonkey_loader.user.js`）

---

## 第一部分（Day 1）：过无限 `debugger` 的底层原理与隐身反侦察

### 1. 无限 `debugger` 的 4 大高频触发路径

网页反调试最常见的手段不是单次断点，而是利用定时器 + 动态构造器制造“关不完的死循环断点”，同时配合时间差检测（`Date.now()` / `performance.now()`）判断开发者工具是否已打开。

| 触发路径 | 典型混淆写法 | 为什么普通“一律不在此处暂停”容易失效 | Hook 拦截策略 |
| :--- | :--- | :--- | :--- |
| **① `Function` 构造器（最常见）** | `(function(){}).constructor("de"+"bugger")()`、`new Function("debugger")()` | 每次执行都会生成一个新的 `VMxxxx` 临时脚本，DevTools 按文件行号设置的 `Never pause here` 无法跨 VM 复用 | Hook `Function.prototype.constructor` 与全局 `Function`，仅对最后一个参数（函数体字符串）剥离 `\bdebugger\b\s*;?` |
| **② `AsyncFunction` 变体** | `(async ()=>{}).constructor("debugger")()` | 很多简陋 Hook 只改了 `Function.prototype.constructor`，漏掉了 `AsyncFunction` 原型上的独立构造器 | 额外取 `Object.getPrototypeOf(async function(){}).constructor` 一并拦截 |
| **③ `eval` 动态执行** | `eval("debugger")`、`(0, eval)("de"+"bugger")` | 同样动态生成 VM 断点，常与 OB 混淆大数组解密配合使用 | Hook `globalThis.eval` 剥离 `debugger`（**见下方关键避坑**） |
| **④ 定时器循环陷阱** | `setInterval("debugger", 500)` 或 `setInterval(() => { debugger; }, 500)` | 即使过掉一次，几百毫秒后再次弹出，阻塞整个调试节奏 | 对字符串参数剥离 `debugger`；对函数参数用原生 `Function.prototype.toString.call(fn)` 检查源码，含字面量 `debugger` 则静默拦截返回 `0` |

> **关键工程细节：为什么正则要拆成 `DEBUGGER_TEST_RE` 和 `DEBUGGER_STRIP_RE`？**
> 带 `/g` 标志的正则在调用 `.test()` 时会自动推进 `lastIndex`，连续匹配同一个字符串可能出现一次 `true`、一次 `false` 的诡异漏判。工程上必须将**检测正则（无 `/g`）**与**替换正则（带 `/g`）**分开，并用单词边界 `\bdebugger\b` 防止误伤 `debuggerMode`、`is_debugger` 等业务变量名。

---

### 2. 高阶避坑：Hook `eval` 的“直接 vs 间接作用域陷阱”

在 JavaScript 规范中：
- **直接调用 `eval("x + 1")`** 可以在当前函数**局部作用域**内读写局部变量 `x`；
- **间接调用**（如 `const e = eval; e("x + 1")` 或经由 Hook 包装后调用 `origEval.call(globalThis, code)`）只能在**全局作用域**执行！

**实战应对策略**：
- 如果目标网站仅把 `eval` 用于反调试或全局脚本加载，`01_anti_debugger.js` 默认开启 `hookEval: true` 即可直接秒杀；
- 如果发现注入后页面报 `ReferenceError: xxx is not defined`，说明站点内部用直接 `eval` 读取了闭包局部变量——此时在控制台执行一句 `__YC_ANTI_DBG__.setEvalHook(false)` 立即恢复原生 `eval`，改用 DevTools 条件断点（`false`）或本地代理替换文件解决。

---

### 3. 反侦察隐身：从 `Symbol` 属性升级到闭包私有 `WeakMap`

在 W1 热身版 `env_proxy.js` 中，我们给伪造函数挂了不可枚举的 `Symbol` 来伪装 `Function.prototype.toString`。但在高对抗站点（瑞数 / 抖音 / 极验等）下，风控会进一步执行：

```js
Object.getOwnPropertySymbols(Function.prototype.toString) // 期望为 []
Object.getOwnPropertySymbols(Function.prototype.constructor) // 期望为 []
Reflect.ownKeys(setInterval) // 检查是否多出陌生键
(function () {}).constructor === Function // 检查引用恒等性
(() => {}) instanceof Function // 检查 WrappedFunction.prototype === origFunction.prototype
```

`01_anti_debugger.js` 提前引入了 **W3 周末将落入 `env_proxy.js` v2 的核心隐身模式**：
1. 用 IIFE 闭包内不可外部访问的 `const nativeSourceMap = new WeakMap()` 记录 `fn -> 'function xxx() { [native code] }'`；
2. 目标函数本身**零新增属性、零新增 Symbol**，`Object.getOwnPropertySymbols` 和 `Reflect.ownKeys` 彻底干净；
3. 将 `WrappedFunction.prototype = origFunction.prototype` 且保留形参个数 `length === 1`、函数名 `name === 'Function'`，防止 `instanceof` 和签名特征检测露馅。

---

### 4. DevTools 组合拳（什么时候用 Hook，什么时候不用？）

- **静态文件里的死 `debugger;` 语句**（非 `VMxxxx` 动态生成）：直接右键行号 → **Never pause here（一律不在此处暂停）** 或 **Add conditional breakpoint** 填 `false`，比改代码更零侵入。
- **动态 `VMxxxx` 无限 `debugger`**：必须用 `01_anti_debugger.js` 在 `@run-at document-start` 抢先注入（或在页面停在第一个断点前通过 Snippets 注入）。
- **时间差检测**（`const t0 = Date.now(); debugger; if (Date.now() - t0 > 100) ...`）：只要 Hook 掉 `debugger` 让它根本不暂停，时间差就自然小于 1ms，连带时间差检测一并失效！

---

### 5. Day 1 费曼自检题（今晚 30 分钟打卡用）

跑完 `node tools/browser_hooks/verify_day1_anti_debugger.js` 后，试着用自己的话回答下面 3 个问题（不需要背定义，能讲清“为什么”即通关）：

1. 为什么在 `01_anti_debugger.js` 中给 `WrappedFunction` 赋值 `WrappedFunction.prototype = origFunction.prototype` 至关重要？如果不写这一行，哪一类常见 JS 表达式会立刻露馅？
2. 为什么说用闭包私有 `WeakMap` 保护 `Function.prototype.toString`，比 W1 热身版里在函数上挂不可枚举 `Symbol` 更隐蔽？风控用哪个原生 API 能直接识破 `Symbol` 方案？
3. 为什么对 `globalThis.eval` 做 Hook 在极少数站点会导致 `ReferenceError`？遇到这种情况应该怎么切方案？

---

## 第二部分（Day 2）：Cookie / Header / XHR & Fetch 网络层定位 Hook

- **关联脚本**：`tools/browser_hooks/02_cookie_network_hook.js`、`tools/browser_hooks/verify_day2_cookie_network.js`

### 1. 为什么抓到加密参数后，首选网络层 Hook 而不是盲搜源码？

面对混淆代码（如变量名全变成 `_0x4f2a`），直接全局搜索 `x-s` 或 Cookie 名往往搜不到（字符串被拆表或 Base64 编码）。但无论前端混淆得多离谱，最终**写 Cookie 必须走 `Document.prototype.cookie` 的 setter，发自定义签名头必须走 `XMLHttpRequest.prototype.setRequestHeader` 或 `window.fetch`**——卡住浏览器原生出口，一断住就能沿着 DevTools 的 Call Stack 向上 2~3 帧直达加密算法入口！

### 2. 三大核心机制与高频踩坑点

| 拦截目标 | 网上简陋脚本常见坑点 | `02_cookie_network_hook.js` 标准解法 |
| :--- | :--- | :--- |
| **`document.cookie`** | 直接 `Object.defineProperty(document, 'cookie', ...)` 在实例上硬盖属性，未保存原 getter/setter 导致写 Cookie 失效；或被风控查 `Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')` 识破 | 从 **`Document.prototype`** 取出原属性描述符（保存 `origDesc.get` / `origDesc.set`），挂回原型并用闭包 `WeakMap` 将 getter/setter 伪装为 Chrome 原生格式：`function get cookie() { [native code] }` / `function set cookie() { [native code] }` |
| **`XMLHttpRequest`** | 在 `open` 里直接往实例挂 `this._url = url`，容易被风控遍历 XHR 实例属性发现 | 用闭包私有 `const xhrMetaMap = new WeakMap()` 绑定 `xhrInstance -> { method, url, headers }`，**XHR 实例自身零污染** |
| **`window.fetch`** | 只检查 `init.headers['x-s']`，一旦站点用 `new Headers()`、数组元组 `[['x-s', ...]]` 或 `new Request(url, { headers })` 传参就彻底漏拦；严格模式下 `origFetch.apply(this, ...)` 传 `undefined` 触发 `Illegal invocation` | 统一实现 `normalizeHeaders()` 兼容全部 **4 种合法传参形态**（`init.headers` 优先覆盖 `Request.headers`），转发时传 `this == null ? GLOBAL : this` |

> **多脚本链式共存设计**：当页面同时注入 `01_anti_debugger.js` 与 `02_cookie_network_hook.js` 时，后加载的 `safeToString` 会把前者保存为 `origFnToString`——查不到自己的 `WeakMap` 就逐级向上委托，既零全局污染又互不覆盖！

### 3. 控制台实战布控三板斧

默认注入后为**静默观察模式**（只打印不暂停，防止一开始就被杂项请求卡死），打开 DevTools Console 一行命令精准上锁：

```js
// 1. 抓瑞数后缀 T Cookie 或小红书 a1 生成栈（命中即断住）
__YC_NET_HOOK__.watchCookie(/FSSBBIl|a1|__ac_signature/i, true)

// 2. 抓 x-s / x-t / x-sign 等签名头生成栈（XHR 与 Fetch 同步生效）
__YC_NET_HOOK__.watchHeader(/^x-s$|^x-t$|sign/i, true)

// 3. 只盯着特定接口的请求，屏蔽埋点与上报噪音
__YC_NET_HOOK__.watchUrl('/api/sns/web/v1/search', false)

// 查看汇总 / 清空过滤 / 一键还原
__YC_NET_HOOK__.stats()
__YC_NET_HOOK__.clearFilters()
__YC_NET_HOOK__.uninstall()
```

### 4. Day 2 费曼自检题（边做边学 3 问）

跑完 `node tools/browser_hooks/verify_day2_cookie_network.js` 后，试着用自己的话过一遍：

1. 为什么 Hook `cookie` 要优先对 `Document.prototype` 动手并保存原 `Object.getOwnPropertyDescriptor`，而不是直接在 `document` 上赋值一个普通函数？
2. 在 XHR Hook 里，`setRequestHeader(k, v)` 拿到的是 Header 键值对，但此时并不知道请求 URL（URL 是在前面的 `open(method, url)` 传入的）。我们用什么数据结构把 `open` 和 `setRequestHeader` 关联起来，才能做到既拿到 URL 又不在 `xhr` 对象上留痕迹？
3. 如果某网站用 `fetch(new Request('/api/list', { headers: new Headers({ 'X-s': '123' }) }))` 发请求，为什么只写 `init?.headers?.['X-s']` 的旧 Hook 会彻底抓瞎？

---

## 第三部分（Day 3）：JSON / 编码 / Storage Hook + 油猴统一入口 + DevTools Logpoint 速查

- **关联脚本**：`tools/browser_hooks/03_json_crypto_hook.js`、`tools/browser_hooks/tampermonkey_loader.user.js`、`tools/browser_hooks/verify_day3_json_crypto.js`

### 1. 数据层定位心法（什么场景用哪个 Hook？）

当你用 Day 2 的网络层 Hook 发现请求体或响应体是一整坨密文（例如 `data: "U2FsdGVkX1..."`）时，用数据层 Hook 可以**跳过中间几十层业务框架代码，直击加解密出入口**：

| 逆向诉求 | 首选 Hook | 原理与定位技巧 |
| :--- | :--- | :--- |
| **找“请求体加密”入口** | `JSON.stringify` | 前端发加密请求前，90% 会先把明文参数对象 `JSON.stringify(params)` 转成字符串再送进 AES / SM4 / 自定义签名函数。布控 `watchStringify(/keyword\|page/i, true)`，断住往上一帧就是加密函数！ |
| **找“响应体解密”出口** | `JSON.parse` | 接口返回加密字符串后，前端解密得到明文 JSON 字符串，下一步几乎必走 `JSON.parse(plainText)`。布控 `watchParse(/items\|records/i, true)`，断住往上一帧就是解密函数！ |
| **找 Base64 / JWT 编码点** | `btoa` / `atob` | 拦截简单混淆拼接或标准 Base64 转换，明文和密文两端都支持匹配。 |
| **找持久化设备指纹 / Token 写入** | `Storage.prototype.setItem` | 同时覆盖 `localStorage` 与 `sessionStorage`，通过 `this === window.localStorage` 自动区分来源。 |

> **关键防坑：`JSON.stringify` Hook 的重入死循环（`inJsonHook` 锁）**
> `JSON.stringify` 是网页调用频率最高的方法之一；如果 Hook 回调函数内部（例如自定义日志打印或格式化对象时）不小心又间接触发了 `JSON.stringify`，会瞬间造成 `Maximum call stack size exceeded` 栈溢出！因此在 `03_json_crypto_hook.js` 中必须用 `try { inJsonHook = true; ... } finally { inJsonHook = false; }` 加重入保护，且默认**必须显式设置 `pattern` 才触发记录**，避免页面卡死。

---

### 2. 油猴 `@require file:///` 本地热加载技巧

见 [tampermonkey_loader.user.js](../../tools/browser_hooks/tampermonkey_loader.user.js)：
- 传统玩法每次改完 Hook 脚本都要手动全选复制粘贴进油猴编辑器，极易遗漏；
- 在 Chrome `chrome://extensions/` → Tampermonkey「详情」中打开 **「允许访问文件网址 (Allow access to file URLs)」** 后，直接用 `// @require file:///D:/spider/tools/browser_hooks/01_anti_debugger.js` 引用本地仓库脚本：
  - 改完本地代码，**刷新网页立刻生效**；
  - Day 1 + Day 2 + Day 3 三个脚本各自维护独立的闭包 `WeakMap`，`Function.prototype.toString` 按加载顺序形成**三层链式委托**，互不覆盖且零 Symbol 泄露。

---

### 3. DevTools Logpoint（无感日志断点）与无侵入调试速查（直通 W7 JSVMP）

当目标站点开启强风控（扫 `Error.stack` 抓 `chrome-extension://`、查原生方法是否带 `.prototype`、或对加密耗时做严格时间差检测 `Date.now() - t0 > 100`）导致任何 JS Hook 都可能惊动风控时，直接切 **DevTools 原生零侵入组合拳**：

| 场景 | DevTools 操作 | 核心优势 |
| :--- | :--- | :--- |
| **只看变量值不暂停（避开时间差风控）** | Sources 面板右键行号 → **Add logpoint...** → 输入 `'入参:', uri, '结果:', sign` | **不触发暂停**，程序全速跑完，时间差 < 1ms，`Error.stack` 与原生原型链 100% 纯净，是 W7 **JSVMP 插桩吐日志**的核心手法 |
| **在运行期偷偷改变量值（不中断执行）** | 右键行号 → **Add conditional breakpoint...** → 输入 `(flag = false, false)` | 逗号表达式先执行副作用改值，末尾返回 `false` 永不暂停！同样可用于单行静默绕过静态 `debugger` |
| **跳过静态文件里的死 `debugger`** | 右键该行号 → **Never pause here** | 零修改原文件，单行永久静默 |
| **必须注入 Hook 但要消除 `chrome-extension://`** | DevTools → Sources → **Overrides**（本地替换目标站自己的 `.js` 文件并在文件首行插入 Hook） | 报错调用栈里只会出现目标站点自己的域名 URL，彻底抹除扩展指纹 |

---

### 4. Day 3 费曼自检题（今晚 30 分钟打卡用）

跑完 `node tools/browser_hooks/verify_day3_json_crypto.js` 后，试着用自己的话过一遍这 3 题：

1. 遇到「接口响应 body 是一整段加密乱码，想快速找到前端是在哪里解密的」，为什么优先布控 `JSON.parse` 而不是 `JSON.stringify`？
2. 为什么在 Hook `JSON.stringify` 时，需要加一个 `inJsonHook` 布尔锁（`try ... finally`）？如果不加可能会发生什么？
3. 面对会检测 `Error.stack` 里的 `chrome-extension://` 且有时间差检测的硬核站点（例如未来 W7 的 JSVMP），为什么 DevTools **Logpoint（无感日志断点）** 能同时绕过这两项检测？
