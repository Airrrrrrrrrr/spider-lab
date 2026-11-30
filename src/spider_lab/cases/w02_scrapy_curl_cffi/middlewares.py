"""基于 curl_cffi 的 Scrapy 异步 TLS / HTTP2 指纹伪造下载中间件。

核心架构设计（衔接 W2 Day 1~3 源码解构结论）：
1. 优雅自卸载：当 settings 中 `CURL_CFFI_ENABLED = False` 时抛出 `NotConfigured`；
2. 协程桥接：在 `AsyncioSelectorReactor` 下编写 `async def process_request`，
   彻底规避同步阻塞 Reactor；
3. 短路下载器：拿到 `curl_cffi` 响应后封装为 `HtmlResponse` 直接返回，跳过默认下载器；
   当请求设置 `meta["use_curl_cffi"] = False` 时返回 `None` 放行给默认下载器；
4. 长连接复用：按 `impersonate` 维度缓存 `AsyncSession` 连接池，
   并在 `spider_closed` 信号中统一异步关闭；
5. 重试无缝衔接：超时异常转为 `DownloadTimeoutError`（命中原生 `RetryMiddleware`），
   其他网络错误透传冒泡。
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from curl_cffi.requests import AsyncSession
from curl_cffi.requests.errors import RequestsError
from curl_cffi.requests.exceptions import Timeout as CurlTimeout
from scrapy import signals
from scrapy.crawler import Crawler
from scrapy.exceptions import DownloadTimeoutError, NotConfigured
from scrapy.http import HtmlResponse, Request

# 跳过由底层传输层自动维护或与浏览器指纹头冲突的请求头
_SKIP_REQUEST_HEADERS = frozenset({"host", "content-length", "accept-encoding", "connection"})
# 响应体已被 curl_cffi 自动解压，移除编码/长度头避免下游重复解压报错
_SKIP_RESPONSE_HEADERS = frozenset({"content-encoding", "content-length", "transfer-encoding"})


def _normalize_scrapy_headers(request: Request, preserve_ua: bool) -> dict[str, str]:
    """将 Scrapy 字节字典 Request.headers 转为 curl_cffi 可接受的普通字符串字典。"""
    headers: dict[str, str] = {}
    for raw_key, raw_values in request.headers.items():
        key = raw_key.decode("latin1") if isinstance(raw_key, bytes) else str(raw_key)
        key_lower = key.lower()
        if key_lower in _SKIP_REQUEST_HEADERS:
            continue
        # 若未显式要求保留 Scrapy 默认 UA，则交由 curl_cffi impersonate 注入匹配版本的真实 Chrome UA
        if key_lower == "user-agent" and not preserve_ua:
            continue
        if isinstance(raw_values, (list, tuple)):
            decoded = [
                v.decode("latin1") if isinstance(v, bytes) else str(v) for v in raw_values
            ]
            headers[key] = ", ".join(decoded)
        else:
            headers[key] = (
                raw_values.decode("latin1") if isinstance(raw_values, bytes) else str(raw_values)
            )
    return headers


def _normalize_cookies(cookies: Any) -> dict[str, str] | None:
    """兼容 Scrapy Request.cookies 的 dict 与 list[dict] 两种格式。"""
    if not cookies:
        return None
    if isinstance(cookies, dict):
        return {str(k): str(v) for k, v in cookies.items()}
    if isinstance(cookies, list):
        merged: dict[str, str] = {}
        for item in cookies:
            if isinstance(item, dict) and "name" in item and "value" in item:
                merged[str(item["name"])] = str(item["value"])
        return merged or None
    return None


class CurlCffiDownloaderMiddleware:
    """集成 curl_cffi 浏览器 TLS/JA3/JA4 & HTTP/2 指纹伪造的 Scrapy 异步下载中间件。"""

    def __init__(
        self,
        crawler: Crawler,
        impersonate: str = "chrome",
        timeout: float = 15.0,
        default_enabled: bool = True,
        verify_ssl: bool = True,
        session_factory: Callable[..., Any] = AsyncSession,
    ) -> None:
        self.crawler = crawler
        self.default_impersonate = impersonate
        self.default_timeout = timeout
        self.default_enabled = default_enabled
        self.verify_ssl = verify_ssl
        self._session_factory = session_factory
        self._sessions: dict[str, Any] = {}

    @classmethod
    def from_crawler(cls, crawler: Crawler) -> CurlCffiDownloaderMiddleware:
        settings = crawler.settings
        if not settings.getbool("CURL_CFFI_ENABLED", True):
            raise NotConfigured("CURL_CFFI_ENABLED=False, middleware disabled.")

        mw = cls(
            crawler=crawler,
            impersonate=settings.get("CURL_CFFI_IMPERSONATE", "chrome"),
            timeout=settings.getfloat("CURL_CFFI_TIMEOUT", 15.0),
            default_enabled=settings.getbool("CURL_CFFI_DEFAULT_ENABLED", True),
            verify_ssl=settings.getbool("CURL_CFFI_VERIFY_SSL", True),
        )
        crawler.signals.connect(mw.spider_closed, signal=signals.spider_closed)
        return mw

    def _get_session(self, impersonate: str) -> Any:
        """按 impersonate 配置懒创建并复用 AsyncSession 长连接池。"""
        session = self._sessions.get(impersonate)
        if session is None:
            session = self._session_factory(
                impersonate=impersonate,
                timeout=self.default_timeout,
                verify=self.verify_ssl,
            )
            self._sessions[impersonate] = session
        return session

    async def process_request(self, request: Request) -> HtmlResponse | None:
        """拦截并代发请求：关闭时返回 None 放行，启用时返回 HtmlResponse 短路默认下载器。"""
        use_curl_cffi = request.meta.get("use_curl_cffi", self.default_enabled)
        if not use_curl_cffi:
            return None

        impersonate = str(request.meta.get("impersonate", self.default_impersonate))
        timeout = float(request.meta.get("download_timeout", self.default_timeout))
        proxy = request.meta.get("proxy")
        allow_redirects = not request.meta.get("dont_redirect", False)
        preserve_ua = bool(request.meta.get("curl_cffi_preserve_ua", False))

        req_headers = _normalize_scrapy_headers(request, preserve_ua=preserve_ua)
        req_cookies = _normalize_cookies(request.cookies)
        req_kwargs: dict[str, Any] = {
            "headers": req_headers or None,
            "cookies": req_cookies,
            "timeout": timeout,
            "allow_redirects": allow_redirects,
        }
        if proxy:
            req_kwargs["proxy"] = proxy
        if request.body:
            req_kwargs["data"] = request.body

        session = self._get_session(impersonate)
        stats = self.crawler.stats
        if stats is not None:
            stats.inc_value("curl_cffi/request_count")

        try:
            resp = await session.request(request.method, request.url, **req_kwargs)
        except CurlTimeout as exc:
            if stats is not None:
                stats.inc_value("curl_cffi/timeout_count")
            raise DownloadTimeoutError(f"curl_cffi timeout for {request.url}: {exc}") from exc
        except RequestsError:
            if stats is not None:
                stats.inc_value("curl_cffi/exception_count")
            raise

        if stats is not None:
            stats.inc_value(f"curl_cffi/response_status/{resp.status_code}")

        resp_headers = {
            k: v
            for k, v in dict(resp.headers).items()
            if str(k).lower() not in _SKIP_RESPONSE_HEADERS
        }
        request.meta["curl_cffi_impersonate"] = impersonate
        request.meta["curl_cffi_used"] = True

        return HtmlResponse(
            url=str(resp.url),
            status=int(resp.status_code),
            headers=resp_headers,
            body=resp.content,
            request=request,
            encoding=resp.encoding or "utf-8",
        )

    async def spider_closed(self) -> None:
        """爬虫关闭时统一异步释放所有复用的 curl_cffi AsyncSession 连接池。"""
        sessions = list(self._sessions.values())
        self._sessions.clear()
        for session in sessions:
            await session.close()
