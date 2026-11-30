# W02 学习笔记：定制版 Scrapy 源码解构与异步引擎架构

- **记录日期**：2026-11-30（持续更新：Day 1 / Day 2 / Day 3）
- **核心目标**：打破企业定制 Scrapy 的“黑盒感”，吃透 Spider 生命周期、双层去重、管道/中间件/信号扩展及底层事件循环原理，为周末编写现代原生 Scrapy + `curl_cffi` 异步中间件打底。
- **脱敏声明**：本文仅记录通用框架架构原理、设计模式与工程权衡，不含任何内部主机地址、凭据或敏感业务标识。

---

## 第一部分（Day 1）：Spider 基类生命周期与双层去重机制

### 1. `from_crawler()` 生命周期与配置读取陷阱

Scrapy 启动爬虫时不是简单调用 `Spider.__init__()`，而是统一通过类方法 **`from_crawler(cls, crawler, *args, **kwargs)`** 完成组件装配：

```text
Crawler.crawl()
  └── cls.from_crawler(crawler, *args, **kwargs)
        ├── 1. 实例化 spider 并绑定 crawler (_set_crawler) 以获取 settings / stats / signals
        ├── 2. 读取运行环境开关 (如 IS_MASTER / MOCK_UPLOAD / 日志开关)
        ├── 3. 注册或复用数据源唯一 ID (按 guid 查询：存在复用并更新元信息，不存在自增分配)
        ├── 4. 立即关闭注册用的临时数据库连接 (长连接留给 Pipeline 在 open_spider 管理)
        └── 5. 若启用附件功能，按需初始化外部存储客户端与 Redis 去重连接
```

#### 关键工程坑复盘：`settings.get()` vs `settings.getbool()`
- 在 `settings.py` 中配置 `IS_MASTER = False` 时，Python 解析为真正的布尔值 `False`。
- 但通过命令行 `-s IS_MASTER=False` 传入时，Scrapy 收到的是**字符串 `'False'`**。
- **对比差异**：
  - `settings.getbool('IS_MASTER', True)`：Scrapy 内置类型转换，能把 `'False'` / `'0'` 正确解析为 `False`；
  - `settings.get('IS_MASTER', True)`：原样返回字符串 `'False'`。在 Python 中非空字符串布尔值为 **`True`**，因此 `if not is_master:` 判定为 **`False`**，直接跳过测试环境隔离后缀（如 `_test`），导致错写生产环境的去重集合！
- **工程教训**：读布尔开关一律坚持使用 `settings.getbool()`；且关键环境开关（测试/生产）绝不依赖默认值回退（默认回退为 `True` 极具破坏性），必须显式声明在配置中。

---

### 2. 单线程事件循环（Reactor）下的同步阻塞风险

- Scrapy 底层基于 Twisted **单线程事件循环（Reactor）**，所有网络 IO、定时器和回调共享同一条主线程。
- 定制 Spider 的附件回调 `download_file(self, response)` 是同步方法，内部直接调用了带 `@retry`（含同步 `time.sleep`）的同步文件上传客户端。
- **后果**：一旦远程文件存储不可达或发生长超时，同步 Socket 等待 + 同步重试休眠会**完全冻结 Reactor 主线程**，导致同一进程内其余所有正在并发下载的页面请求全部饿死超时。
- **对周末实战的启发**：在现代 Scrapy（启用 `AsyncioSelectorReactor`）中接入 `curl_cffi` 等外部客户端时，**必须使用异步版本（`AsyncSession` + `await`）**，并在 `spider_opened` / `spider_closed` 复用长连接会话，严禁在协程/回调中混入同步阻塞请求。

---

### 3. 双层去重架构：`RFPDupeFilter` 与“延迟落库”闭环

#### (1) 原生 `RFPDupeFilter` 与 `request_fingerprint()`
- **指纹构成**：对 `request.method` + `canonicalize_url(request.url, keep_fragments=False)`（URL Query 参数自动排序、默认丢弃 `#fragment`）+ `request.body` 计算 `SHA-1` 摘要。
- **默认忽略 Headers**：防止每次请求携带的动态 Cookie / UA / Trace-ID 击穿去重。
- **内存管理细节**：内部使用 `weakref.WeakKeyDictionary` 缓存单个 `Request` 对象的指纹计算结果；一旦 `Request` 生命周期结束被 GC 回收，缓存条目自动释放，杜绝内存泄漏。
- **多账号/自定义头去重边界（场景 A vs 场景 B）**：
  - **场景 A（公共数据采集 · 多账号仅为并发/防风控号池）**：如公开文章/商品详情接口，账号 A 与账号 B 返回内容完全一致。此时**绝不能**把 `Authorization` 纳入指纹——应保持默认忽略 Headers，避免多账号重复抓同一份数据；仅当账号 A 请求异常时，由 `RetryMiddleware` 自动打上 `dont_filter=True` 并切换账号 B 重试。
  - **场景 B（私有数据/差异化资源 · Header 直接决定返回哪份数据）**：如 `POST /api/v1/my/orders`（服务端靠 `Authorization` 判断门店归属）、`Accept-Language` 多语言或 `Range` 分片头。此时不同 Header 对应不同资源，标准解法有两种：
    1. **推荐（精准指纹）**：自定义 DupeFilter / Fingerprinter，调用 `request_fingerprint(request, include_headers=['Authorization'])`，让「账号 A 的订单 ≠ 账号 B 的订单」的同时仍能拦住「账号 A 重复发两次相同请求」；
    2. **按需跳过（自管调度）**：若业务层已自行管理去重，给请求设置 `Request(..., dont_filter=True)` 直接绕过框架去重器。

#### (2) 定制附件去重器（继承 `RFPDupeFilter`）的路由分流与“延迟写入”设计
定制去重器在 `request_seen(request)` 中根据 `request.callback.__name__` 将请求一分为二：

| 请求类型 | 存储介质 | 生命周期 | 写入指纹时机 |
| :--- | :--- | :--- | :--- |
| **普通列表/详情页** | 进程内存 `set`（可选 `JOBDIR` 落盘） | 单次运行内去重（下次定时增量重扫） | 调度器入队判定时**立即写入** |
| **附件下载请求** | Redis Set（跨批次持久化） | 跨次运行永久去重（避免重复上传大文件） | **延迟写入**：入队时只查 `SISMEMBER` 并将 `fp` 存入 `request.meta['fp']`；直到回调确认 HTTP 200 且上传成功拿到远程文件 ID 后，才执行 `SADD` 落库 |

- **架构权衡（Trade-off）**：
  - **收益**：彻底规避“附件下载超时/上传失败，却因指纹提前写入 Redis 而被永久过滤丢件”的故障；
  - **代价**：同一批次运行中，若两个不同详情页同时引用同一个尚未上传完毕的附件 URL，第二个请求查 Redis 时仍未命中，可能触发同批次内重复下载上传一次（属于可接受的幂等代价，换取了高可靠性）。

---

## 第二部分（Day 2）：管道、中间件、信号监控与全景数据流图

### 1. Item Pipeline 分层设计（基类管理资源，子类实现业务落盘）

- **模板方法分工**：
  - 基类 `MongoPipeline` 只负责连接与索引生命周期：`from_settings()` 建连接 → `open_spider()` 建 `pid` 唯一索引及 `create_time` / `update_time` 普通索引 → `close_spider()` 关连接。
  - 项目级 `MongoPipe` / `MongoAttachPipe` 覆写 `process_item(item, spider)`：自动注入 `source_id = spider.id`，按 `pid` 查重（不存在则 `insert_one`，已存在则按差异字段 `$set` 更新并将变更字段名写入 `updates`）。
- **“跳过空值/假值更新”的双刃剑**：
  - 判定语句为 `if item[key] and (key not in existed or item[key] != existed[key]):`。
  - **优点**：增量扫描仅重抓列表页（详情正文为空）时，不会误覆盖库里已落盘的正文内容；
  - **陷阱**：若业务确实需要将已有字段更新为 `0`、`False` 或清空为 `""`，该条件会静默跳过。
- **附件合并机制（`merge_item`）的必要性**：
  - 场景 1（首次全量并发）：单条记录含多个附件时，每个附件下载回调各自独立 `yield item`（每次仅携带当前上传完成的单个附件），直接覆盖会导致后到的附件抹掉先入库的附件；
  - 场景 2（增量重跑过滤）：已有附件被去重器拦截，新 `item` 仅携带新增附件，直接覆盖会丢失历史附件。
  - 因此 `MongoAttachPipe.merge_item()` 将库内旧附件列表与新列表按 **`attach_url` 去重合并**后再写回。
- **连环配置陷阱补充**：不止附件去重器，连 `MongoPipeline`、`StartRequestErrorMiddleware`、`CrawlerMonitor`、`CrawlerInvalidMonitor` 均使用了 `settings.get('IS_MASTER')` 而非 `getbool()`，因此命令行传入字符串 `-s IS_MASTER=False` 会一次性将去重、写库与线上监控全部误切到生产环境。

---

### 2. Downloader Middleware vs Spider Middleware 与 `NotConfigured` 标准模式

| 维度 | Downloader Middleware (DM) | Spider Middleware (SM) |
| :--- | :--- | :--- |
| **拦截位置** | **Engine ↔ Downloader**（网络 IO 边界） | **Engine ↔ Spider**（解析逻辑边界） |
| **典型职责** | 代理注入、UA/Header 改写、TLS 指纹替换（周末 `curl_cffi`）、失败重试 | 状态码过滤（`HttpErrorMiddleware`）、深度控制、捕获 Spider/初始请求异常 |
| **核心钩子** | `process_request` / `process_response` / `process_exception` | `process_spider_input` / `process_spider_output` / `process_spider_exception` |

- **`raise NotConfigured`（全版本通用标准）**：
  - 从 Scrapy 1.x 一直到最新的 Scrapy 2.11 / 2.12+，DM、SM、Pipeline、Extension 均支持在 `from_crawler()` 或 `__init__()` 中判断开关关闭时抛出 `scrapy.exceptions.NotConfigured`；
  - 引擎在装配组件链时自动捕获该异常并将其彻底跳过，实现**配置一键启停 + 零运行时开销**。
- **反面教材警示**：定制代理中间件在同步 `process_request` 中直接调用 `requests.get()` 获取代理，会阻塞单线程 Reactor。周末实战在 `AsyncioSelectorReactor` 下改为 `async def process_request` + `await` 即可根治。

---

### 3. 信号总线（`crawler.signals.connect`）与无侵入监控扩展

- **观察者模式解耦**：业务 Spider 无需写任何监控代码，扩展组件在 `from_crawler()` 订阅引擎信号：
  - `signals.spider_opened`：绑定 `spider.id`（`source_id`）与配置，延迟建连不空占数据库句柄；
  - `signals.spider_error`：借助 `stats.inc_value(error_type)` 对同类型异常堆栈只记录首次（防刷爆监控表），并通过 `spider.error_sign = True` 跨组件通知异常中间件；
  - `signals.spider_closed`：爬虫收尾时临时建连 → 汇总写监控库 → 立刻关连接。
- **失效监控的“低频站点误判盲区”**：
  - 失效监控扩展在 `spider_closed` 时检查 `stats.get_value('item_scraped_count', 0)`：若本次抓到 0 条则连续无更新计数 `+1`，达到 `>= 3` 判定为失效（`is_invalid = 1`）；后续一旦重新抓到数据（`> 0`）则自动归零自愈。
  - **工程启示**：对于平均一周才发 1 条公告的低频站点，如果增量模式直接跳过列表页且一条都不 `yield item`，连续定时运行 3 次就会被误判失效；常见对策是维护低频白名单，或在增量时仍对首页最新 1 页执行 `yield item` 交由 Pipeline 差异比对跳过写库（既证明站点存活可解析，又不产生冗余写库）。

---

### 4. 全景数据流架构图（Scrapy 五大核心组件 + 定制层插槽）

```mermaid
flowchart LR
    subgraph Boot["启动装配 (from_crawler)"]
        SP_INIT["Spider基类.from_crawler<br/>注册/复用 source_id (save_source)"]
    end

    SP["Spider<br/>(业务解析 + 附件回调)"]
    SM["Spider Middleware<br/>(HttpError + 初始请求异常监控)"]
    ENG["Scrapy Engine<br/>(单线程事件循环中枢)"]
    SCH["Scheduler + DupeFilter<br/>(普通页内存去重 / 附件Redis延迟落库)"]
    DM["Downloader Middleware<br/>(代理注入 + Retry + 周末CurlCffi)"]
    DL["Downloader<br/>(Twisted / 周末Asyncio+curl_cffi)"]
    PIPE["Item Pipeline<br/>(按pid差异更新 / 按attach_url合并附件)"]
    EXT["Extensions 信号总线<br/>(报错监控 + 连续3次0条失效监控)"]

    SP_INIT -.-> SP
    SP -- "1. yield Request" --> SM
    SM --> ENG
    ENG -- "2. enqueue_request" --> SCH
    SCH -- "3. next_request" --> ENG
    ENG -- "4. process_request" --> DM
    DM --> DL
    DL -- "5. Response" --> DM
    DM -- "6. process_response" --> ENG
    ENG -- "7. process_spider_input / exception" --> SM
    SM -- "8. callback (parse / download_file)" --> SP
    SP -- "9. yield Item" --> ENG
    ENG -- "10. process_item" --> PIPE

    ENG -. "signals: spider_opened / spider_error / spider_closed" .-> EXT
    ENG -. "signals: start_error / spider_closed" .-> SM
```

---

## 第三部分（Day 3）：Twisted `Deferred` vs `AsyncioSelectorReactor` 原理

> 待 Day 3 走读核心引擎主干并完成隔离环境 `uv add scrapy` 验证后补全。
