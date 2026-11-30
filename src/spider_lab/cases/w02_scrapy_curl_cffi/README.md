# 「三分钟唤醒卡片」— Scrapy 异步 + `curl_cffi` TLS/HTTP2 指纹中间件

## 1. 目标概览
- **案例名称**：`W2：Scrapy 2.20 (AsyncioSelectorReactor) + CurlCffiDownloaderMiddleware`
- **技术标签**：`[Scrapy 2.20 / AsyncioSelectorReactor / Downloader Middleware / curl_cffi / JA3&JA4 / HTTP2 / Pydantic v2]`
- **复盘日期**：`2026-11-30`

## 2. 核心架构一句话识别
- **接入方式**：Downloader Middleware（权重 `580`，排在 `RetryMiddleware(550)` 之后）在 `async def process_request()` 中用复用的 `curl_cffi.requests.AsyncSession` 代发请求，直接 `return HtmlResponse(...)` **短路默认 Twisted 下载器**；设置 `meta["use_curl_cffi"] = False` 时 `return None` 放行。
- **实测指纹差异**（`tls.browserleaks.com/json`）：
  - 默认 Twisted：`JA4 = t13d301000_...`（HTTP/1.1，无 Akamai H2 指纹），`UA = Scrapy/2.20.0`；
  - `curl_cffi (chrome)`：`JA4 = t13d1517h2_8daaf6152771_cb7bf5808d99`（真实 HTTP/2），`Akamai = 52d84b11737d980aef856699f885ca86`（Chrome 经典伪头序 `m,a,s,p`；JA3 因 Chrome Extension 随机排列每次变化，JA4 保持稳定）。

## 3. 关键工程实现（5 行定位）
1. `middlewares.py:from_crawler`：`CURL_CFFI_ENABLED=False` 时 `raise NotConfigured` 零开销自卸载，绑定 `signals.spider_closed`。
2. `middlewares.py:_get_session`：按 `impersonate` 维度懒创建并缓存 `AsyncSession` 连接池，关闭时统一 `await session.close()`。
3. `middlewares.py:process_request`：清洗冲突请求头（`Host` / `Content-Length` / `Accept-Encoding` / 默认 Scrapy UA），自动透传 Method/Headers/Cookies/Body/Proxy/Timeout。
4. **重试兼容**：将 `CurlTimeout` 转译为 Scrapy 原生 `DownloadTimeoutError`，并在 `RETRY_EXCEPTIONS` 追加 `curl_cffi.requests.errors.RequestsError`，无缝衔接原生 `RetryMiddleware`。
5. `pipelines.py`：接入 `CrawlRecord`（Pydantic v2）完成空白规整、SHA-256 指纹去重（重复抛 `DropItem`）与 JSONL 落盘。

## 4. 核心坑点速查
- **事件循环前提**：`TWISTED_REACTOR` 必须为 `twisted.internet.asyncioreactor.AsyncioSelectorReactor`，否则 `deferred_from_coro` 无法把 `asyncio.Future` 桥接为 `Twisted Deferred`。
- **响应头防二次解压**：`curl_cffi` 已自动解压响应体，封装 `HtmlResponse` 时需剥离 `Content-Encoding` / `Content-Length` / `Transfer-Encoding`。
- **Scrapy 2.20 现代签名**：中间件与管道方法及 `stats.inc_value()` 不再接收 `spider` 形参，避免 `ScrapyDeprecationWarning`。

## 5. 本地一键复现命令
```powershell
# 运行完整闭环（TLS 指纹对照 + SSR1 前 3 页 30 条去重落盘）
uv run python -m spider_lab.cases.w02_scrapy_curl_cffi.run

# 仅跑指纹对照 / 仅跑 SSR1 增量（1 页）
uv run python -m spider_lab.cases.w02_scrapy_curl_cffi.run --mode compare
uv run python -m spider_lab.cases.w02_scrapy_curl_cffi.run --mode crawl --update

# 自动化离线单测 + 代码规范检查（不影响全局 Python 3.6.8）
uv run pytest -v
uv run ruff check .
```
