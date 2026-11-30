# W2 任务执行卡：解构定制版 Scrapy 源码 + 原生异步中间件改造

- **起止周次**：第 2 周（2026-11-30 起）
- **所属阶段**：第一阶段（W1–W3）破冰唤醒与工程底座重塑 · **L2 抓取框架与网络协议对抗**
- **节奏约定**：工作日每晚 **30 分钟微任务**（低阻力源码拆读 + 笔记沉淀）+ 周末 **半天 3~4 小时深度实战**
- **安全与隔离红线**：
  1. **脱敏红线**：所有沉淀到本仓库 `docs/notes/` 的源码拆解笔记与架构图，**严禁写入**公司内网 IP、数据库账号密码、Token、FastDFS/Redis 地址或敏感业务表名，只保留架构原理、生命周期插槽与通用设计模式。
  2. **只读红线**：拆读本机 Python 3.6.8 下的定制版 Scrapy 源码一律**纯只读**，严禁修改原包文件，也不要直接导入任意业务项目的 `run.py`（避免触发 `source_id` 注册写库）。
  3. **双轨隔离红线**：周末实战安装最新原生 Scrapy 必须通过 `uv add scrapy` 仅装入本仓库 `.venv`（Python 3.12），全局 Python 3.6.8 的定制 Scrapy 2.6.3 零改动。

---

## 一、 本机定制版 Scrapy 源码只读地图（Python 3.6.8）

本机定制包根目录：`C:\Users\Asus\AppData\Local\Programs\Python\Python36\lib\site-packages\scrapy`

| 模块分类 | 核心文件 | 代码体量 | W2 拆读重点 |
| :--- | :--- | ---: | :--- |
| **Spider 基类与附件去重** | `spiders/yczcjk.py` | 157 行 | `YuanchengSpider`、`from_crawler` 注册 `source_id`、附件回调与 `AttachFilter` |
| **原生请求去重器** | `dupefilters.py` | 143 行 | `RFPDupeFilter` 指纹计算（Method/URL/Body/Headers）与持久化机制 |
| **MongoDB 管道** | `pipelines/mongopipe.py` | 43 行 | `MongoPipeline` 生命周期、`IS_MASTER` 路由、按 `pid` 幂等更新语义 |
| **定制代理中间件** | `downloadermiddlewares/requestproxy.py` + `proxyconfig.py` | 54 + 70 行 | `PROXY_ENABLED` 开关与 `process_request` 代理注入流程 |
| **监控扩展与异常中间件** | `extensions/crawlermonitor.py`、`crawlerinvalidmonitor.py`、`spidermiddlewares/starterror.py` | 189 / 135 / 108 行 | Scrapy 信号机制（`spider_opened` / `spider_closed` / `item_scraped` / `spider_error`） |
| **框架主引擎对照** | `core/engine.py`、`core/scheduler.py` | 428 / 343 行 | 五大组件数据流主干与 Twisted `Deferred` 回调驱动机制 |

---

## 二、 平日微任务拆解（每晚 30 分钟）

### Day 1 微任务（已完成 ✅ · 2026-11-30）：Spider 基类与去重器拆读
- [x] **只读精读**：`spiders/yczcjk.py`（156 行）+ `dupefilters.py`（143 行）+ `utils/project.py` & `utils/request.py`
- [x] **核心问题通关（费曼自检）**：
  1. `YuanchengSpider.from_crawler()` 在什么时候、用什么唯一标识（`guid`）向库注册 `source_id`？`IS_MASTER` 在哪一层决定连测试库还是生产库？
  2. 附件请求为什么在本地测试远程 FastDFS 不可连时会“冻结 reactor”？同步阻塞调用在事件循环中为什么是致命的？
  3. 原生 `RFPDupeFilter` 默认如何生成请求指纹？定制 `AttachFilter` 复用了什么能力、拦截了哪类请求？
- [x] **产出**：已创建 `docs/notes/w02_scrapy_architecture.md`，完成「第一部分：Spider 基类生命周期与双层去重机制」。

### Day 2 微任务（已完成 ✅ · 2026-11-30）：管道、中间件、监控扩展与架构全景图
- [x] **只读精读**：`pipelines/mongopipe.py`（42 行）+ 普通/附件管道模板 + `downloadermiddlewares/requestproxy.py`（53 行）+ `extensions/crawlermonitor.py` & `crawlerinvalidmonitor.py` 与 `spidermiddlewares/starterror.py`
- [x] **核心问题通关（费曼自检）**：
  1. `MongoPipeline` 的 `open_spider` / `process_item` / `close_spider` 各自职责是什么？为什么定制管道默认会跳过空值/假值更新？附件 `merge_item()` 解决什么问题？
  2. Downloader Middleware 与 Spider Middleware 在请求/响应流向上的拦截顺序、职责边界以及 `raise NotConfigured` 自卸载机制是什么？
  3. Scrapy `crawler.signals.connect(...)` 如何实现业务零侵入的采集统计、异常告警与连续 3 次 0 条失效判定（及低频站误判盲区）？
- [x] **产出**：已在 `docs/notes/w02_scrapy_architecture.md` 补全「第二部分：管道、中间件与信号监控」并绘制 **Mermaid 全链路数据流架构图**。

### Day 3 微任务（已完成 ✅ · 2026-11-30）：Twisted vs `AsyncioSelectorReactor` 原理 + 环境就绪
- [x] **主干走读**：对照 `core/engine.py` 与 `core/downloader/middleware.py` 的核心入口（洋葱模型、3 种返回值分支、`@defer.inlineCallbacks` 闭包与 `deferred_from_coro` 桥接原理）
- [x] **环境验证**：在 `D:\spider` 下执行 `uv add scrapy` 安装原生 Scrapy 2.20.0，并用 `scripts/verify_isolation.py` 复核双轨隔离状态（全局 Python 3.6.8 + 定制 Scrapy 2.6.3 零影响）。

---

## 三、 周末半天实战计划（已完成 ✅ · 2026-11-30）

- **实战目录**：`src/spider_lab/cases/w02_scrapy_curl_cffi/`

### 1. 核心组件：`CurlCffiDownloaderMiddleware` ✅
- [x] 启用 `TWISTED_REACTOR = "twisted.internet.asyncioreactor.AsyncioSelectorReactor"`；
- [x] 在 `from_crawler` 中支持 `CURL_CFFI_ENABLED=False` 抛出 `NotConfigured` 自卸载，绑定 `spider_closed` 信号管理按 `impersonate` 复用的 `curl_cffi.requests.AsyncSession` 连接池；
- [x] 实现 `async def process_request(self, request)`：
  - 支持通过 `request.meta` 按请求覆写 `impersonate`（默认 `chrome`）、`proxy`、`download_timeout`、`use_curl_cffi` 开关（关闭时 `return None` 放行）；
  - 完整透传 HTTP Method（GET/POST）、Headers、Cookies 与 Request Body，自动清理冲突传输头；
  - 将 `curl_cffi` 响应封装为 Scrapy `HtmlResponse` 直接返回（短路默认 Twisted Downloader）；
  - 将超时映射为 `DownloadTimeoutError` 并将 `RequestsError` 加入 `RETRY_EXCEPTIONS`，无缝衔接原生 `RetryMiddleware`。

### 2. 端到端验证与 `CrawlRecord` 管道接入 ✅
- [x] **指纹对照实验**：实测 `https://tls.browserleaks.com/json`，默认 Twisted（HTTP/1.1, 无 Akamai H2）成功切换为 Chrome TLS/HTTP2（`JA4=t13d1517h2_...`, `Akamai=52d84b11737d980aef856699f885ca86`），报告落盘 `output/w02_scrapy_curl_cffi/tls_compare.json`；
- [x] **业务采集闭环**：并发抓通 `https://ssr1.scrape.center/`（支持 `--pages` 全量与 `--update` 增量开关），经 `CrawlRecordJsonlPipeline`（Pydantic v2 校验 + SHA-256 指纹去重）落盘 `output/w02_scrapy_curl_cffi/ssr1_movies.jsonl`（30 条）。

### 3. 测试验收与复盘归档 ✅
- [x] 在 `tests/test_w02_curl_cffi_middleware.py` 编写离线单元测试（Mock `AsyncSession`，覆盖 `NotConfigured`、`return None` 放行、GET/POST 透传与会话复用、超时与重试兼容、Session 释放及管道校验去重）；
- [x] 执行 `uv run pytest -v`（8/8 通过）与 `uv run ruff check .`（0 error）全部绿灯；
- [x] 编写 `src/spider_lab/cases/w02_scrapy_curl_cffi/README.md`（「三分钟唤醒卡片」），并同步更新 `README.md` 与 `docs/roadmap.md` 打卡记录。
