# Spider Lab — 现代爬虫逆向工程化与 AI 数据架构实验室

本仓库用于承接 **16 周可持续进阶计划（路线 B：数据架构与 AI 赋能）**，将过往单脚本逆向经验升级为**高并发跨语言微服务 + 现代异步指纹采集 + 高质量数据流水线**。

完整六层知识体系与 16 周打卡清单见：[docs/roadmap.md](./docs/roadmap.md)

---

## 一、 双轨环境隔离铁律（保护本机工作用 Python 3.6.8）

本机全局环境变量中的 `python` 保持为日常工作所需的 **`Python 3.6.8`**，**不做任何修改**。

在本仓库中，一律通过 **`uv`** 调用项目内独立的 `.venv`（**`Python 3.12`**）：

| 场景 | 执行命令 | 实际运行的解释器 |
| :--- | :--- | :--- |
| **日常公司项目（任意其他目录）** | `python xxx.py` / `scrapy crawl ...` | 全局 `Python 3.6.8`（零影响） |
| **本仓库运行脚本** | `uv run python -m spider_lab.cases.w01_rpc_benchmark.run_demo` | 隔离 `.venv` (`Python 3.12`) |
| **本仓库安装新库** | `uv add <package>` | 仅写入本仓库 `.venv` 与 `pyproject.toml` |
| **本仓库运行测试 / 代码检查** | `uv run pytest` / `uv run ruff check .` | 隔离 `.venv` (`Python 3.12`) |
| **一键核验双轨隔离状态** | `python scripts/verify_isolation.py` 与 `uv run python scripts/verify_isolation.py` | 直观对比全局 3.6.8 与项目 3.12 |

> **提示**：如果你在 VS Code / Antigravity 中打开本项目，可将工作区 Python 解释器指向本目录下的 `.venv\Scripts\python.exe`（仅对当前文件夹生效）。

---

## 二、 目录结构说明

```text
spider/
├── .python-version              # 供 uv 自动识别 Python 3.12（不影响全局 cmd/powershell 的 python）
├── pyproject.toml               # Python 3.12 依赖管理 (httpx / curl_cffi / pydantic v2 / loguru)
├── docs/
│   ├── roadmap.md               # 六层知识体系与 16 周路线图（锁定路线 B：数据架构与 AI 赋能）
│   └── templates/recall_card.md # 「三分钟唤醒卡片」标准复盘模板
├── sign_service/                # Node.js + Fastify 常驻高性能签名微服务（彻底替代 execjs / 写临时文件）
│   ├── server.js                # 统一签名网关 (/health, /providers, /sign/:provider)
│   ├── sandbox/env_proxy.js     # v2 补环境监控与零 Symbol 痕迹 toString 保护底座（附 12 项风控试炼场）
│   ├── tests/env_proxy.test.js  # Node 内置 node:test 自动化对抗测试套件
│   └── providers/               # 独立算法/补环境模块槽位（含 demo_hmac、spa6_webpack）
├── tools/browser_hooks/         # W3 标准化浏览器逆向 Hook 武器库（Snippets / 油猴通用）
├── src/spider_lab/
│   ├── core/sign_client.py      # 异步连接池签名客户端 (对接 Node Fastify 服务)
│   ├── core/http_client.py      # 基于 curl_cffi 的 Chrome TLS/JA3 & HTTP/2 指纹请求封装
│   ├── models/record.py         # Pydantic v2 强类型采集数据校验与幂等指纹模型
│   └── cases/
│       ├── w01_rpc_benchmark/      # 第 1 周破冰联调与并发基准压测案例
│       ├── w01_spa6/               # 第 1 周周末实战：SPA6 异步并发抓取与 JSONL 落盘闭环
│       └── w02_scrapy_curl_cffi/   # 第 2 周周末实战：原生 Scrapy 2.20 + curl_cffi 异步指纹中间件
├── scripts/verify_isolation.py  # 双轨环境零污染自检脚本
└── tests/                       # 自动化单元测试
```

---

## 三、 第 1 周（W1）快速启动与打卡指南

### 1. 启动联调与压测演示
打开两个终端（工作目录均为本仓库根目录）：

```powershell
# 终端 1：启动 Node.js Fastify 常驻签名微服务（默认监听 127.0.0.1:3001）
npm --prefix sign_service start

# 终端 2：使用隔离的 Python 3.12 运行异步并发签名压测 + TLS 指纹验证
uv run python -m spider_lab.cases.w01_rpc_benchmark.run_demo
```

### 2. 本周微任务拆解（每晚 30 分钟 + 周末半天）
- [x] **Day 1 微任务（已完成 · 2026-11-26）**：完成双轨隔离验收与项目迁移至 `D:\spider`；走读 `record.py` / `sign_client.py`，吃透 `Pydantic v2` (`@field_validator` / `@computed_field`) 与 `@dataclass(slots=True, frozen=True)` 选型并沉淀至 `docs/notes/w01_pydantic_and_dataclass.md`。
- [x] **Day 2 微任务（已完成 · 2026-11-27）**：走读 `sign_client.py` / `http_client.py` / `run_demo.py`，掌握 `async with` / `Semaphore` / `TaskGroup` / `curl_cffi` 并沉淀至 `docs/notes/w01_day2_async.md`；完成 `Scrape/spa6` 迁移前契约侦察（见 `docs/tasks/w01_day2_plan.md`）。
- [x] **周末半天实战（已完成 · 2026-11-29）**：
  - [x] 将 `Scrape/spa6` Webpack 签名按需裁剪（4 个核心模块）并接入 `sign_service/providers/spa6_webpack.js`，跑通「Fastify 签名 -> `curl_cffi` 异步并发抓取 10 页 -> `CrawlRecord` 清洗去重落盘 `output/w01_spa6/movies.jsonl`（100 条）」全链路；
  - [x] 用 30 分钟独立小脚本实测体验 `sign_service/sandbox/env_proxy.js` 的缺失属性监控与 `toString` 保护（6/6 通关，复盘见 `docs/notes/w01_env_proxy_warmup.md`）；
  - [x] 参照 `docs/templates/recall_card.md` 补齐 `spa6`「三分钟唤醒卡片」（见 `src/spider_lab/cases/w01_spa6/README.md`）并提交 Git Commit！

---

## 四、 第 2 周（W2）快速启动与打卡指南

### 1. 一键运行 TLS 指纹对照 + SSR1 异步采集闭环
```powershell
# 运行完整闭环（默认 Twisted vs curl_cffi Chrome 指纹对照 + SSR1 前 3 页 30 条落盘）
uv run python -m spider_lab.cases.w02_scrapy_curl_cffi.run

# 仅跑指纹对照 / 仅跑 SSR1 增量（1 页）
uv run python -m spider_lab.cases.w02_scrapy_curl_cffi.run --mode compare
uv run python -m spider_lab.cases.w02_scrapy_curl_cffi.run --mode crawl --update
```

### 2. 本周任务打卡（已完成 ✅ · 2026-11-30）
- [x] **Day 1 & Day 2（源码解构）**：只读拆解定制 Scrapy 基类（`yczcjk.py`）、双层去重器（`RFPDupeFilter` / `AttachFilter`）、管道（`MongoPipeline` / `MongoAttachPipe`）、代理/异常中间件与信号监控扩展，沉淀脱敏笔记与全景 Mermaid 数据流图至 `docs/notes/w02_scrapy_architecture.md`。
- [x] **Day 3（引擎原理与环境隔离）**：走读 `engine.py` / `downloader/middleware.py` 洋葱模型与 `deferred_from_coro` 协程桥接机制，在隔离 `.venv` 完成 `uv add scrapy`（Scrapy 2.20.0）双轨零污染验收。
- [x] **周末实战（Scrapy + `curl_cffi` 异步中间件）**：完成 `CurlCffiDownloaderMiddleware` 与 `CrawlRecordJsonlPipeline`，实测验证 Chrome TLS/HTTP2 指纹切换与 SSR1 30 条去重落盘，通过 `uv run pytest`（8/8）与 `uv run ruff check .`，并补齐「三分钟唤醒卡片」（见 `src/spider_lab/cases/w02_scrapy_curl_cffi/README.md`）。

---

## 五、 第 3 周（W3）快速启动与打卡指南

### 1. 一键运行补环境对抗测试与 Hook 武器库自测
```powershell
# 1. 运行 env_proxy.js v2 自动化对抗测试（Node 20+ 内置 node:test）
npm --prefix sign_service test

# 2. 运行 12 项高仿真风控检测试炼场
node sign_service/sandbox/demo_env_proxy.js

# 3. 校验标准化浏览器 Hook 武器库（Day 1~3）
node tools/browser_hooks/verify_day1_anti_debugger.js
node tools/browser_hooks/verify_day2_cookie_network.js
node tools/browser_hooks/verify_day3_json_crypto.js
```

### 2. 本周任务打卡（已完成 ✅ · 2026-12-14 · 第一阶段 W1–W3 收官）
- [x] **Day 1–Day 3（标准化浏览器 Hook 武器库）**：完成 `tools/browser_hooks/` 下过无限 `debugger`、Cookie/XHR/Fetch、JSON/Base64/Storage 三套零依赖链式隐身 Hook 及油猴 `@require file:///` 统一入口，沉淀原理笔记与 DevTools Logpoint 无感插桩速查至 `docs/notes/w03_browser_hooks.md`。
- [x] **周末实战（`env_proxy.js` v2 重构与对抗测试）**：完成 `WeakMap` 双向恒等代理、原型链全陷阱与返回值递归监控、`Illegal invocation` 兜底、Proxy 不变量守卫、零 Symbol `toString` 隐身工厂（`makeNativeFunction` / `protectGetter`）与结构化缺失报告导出；通过 13 组 `node:test` 单测与 12 项风控试炼场，并补齐「三分钟唤醒卡片」（见 `sign_service/sandbox/README.md`）。
