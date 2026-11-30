"""W2 周末实战离线单元测试（覆盖 CurlCffiDownloaderMiddleware 与 CrawlRecordJsonlPipeline）。"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from curl_cffi.requests.errors import RequestsError
from curl_cffi.requests.exceptions import Timeout as CurlTimeout
from scrapy.exceptions import DownloadTimeoutError, DropItem, NotConfigured
from scrapy.http import HtmlResponse, Request
from scrapy.settings import Settings
from scrapy.statscollectors import MemoryStatsCollector

from spider_lab.cases.w02_scrapy_curl_cffi.middlewares import CurlCffiDownloaderMiddleware
from spider_lab.cases.w02_scrapy_curl_cffi.pipelines import CrawlRecordJsonlPipeline
from spider_lab.cases.w02_scrapy_curl_cffi.run import build_scrapy_settings


@dataclass
class _FakeResponse:
    url: str
    status_code: int = 200
    content: bytes = b"<html><body><h1>ok</h1></body></html>"
    headers: dict[str, str] = field(
        default_factory=lambda: {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Encoding": "gzip",
            "X-Test": "1",
        }
    )
    encoding: str = "utf-8"


class _FakeAsyncSession:
    def __init__(self, impersonate: str, timeout: float, verify: bool = True) -> None:
        self.impersonate = impersonate
        self.timeout = timeout
        self.verify = verify
        self.calls: list[tuple[str, str, dict[str, Any]]] = []
        self.closed = False
        self.next_result: Any = None

    async def request(self, method: str, url: str, **kwargs: Any) -> Any:
        self.calls.append((method, url, kwargs))
        if isinstance(self.next_result, Exception):
            raise self.next_result
        if self.next_result is not None:
            return self.next_result
        return _FakeResponse(url=url)

    async def close(self) -> None:
        self.closed = True


class _FakeSignals:
    def __init__(self) -> None:
        self.connected: list[tuple[Any, Any]] = []

    def connect(self, receiver: Any, signal: Any) -> None:
        self.connected.append((receiver, signal))


def _make_fake_crawler(settings_dict: dict[str, Any] | None = None) -> Any:
    settings = Settings(settings_dict or {})
    crawler = SimpleNamespace(
        settings=settings,
        signals=_FakeSignals(),
        stats=None,
    )
    crawler.stats = MemoryStatsCollector(crawler)
    return crawler


def test_middleware_raises_not_configured_when_disabled() -> None:
    crawler = _make_fake_crawler({"CURL_CFFI_ENABLED": False})
    with pytest.raises(NotConfigured):
        CurlCffiDownloaderMiddleware.from_crawler(crawler)


async def test_process_request_returns_none_when_meta_disabled() -> None:
    created_sessions: list[_FakeAsyncSession] = []

    def factory(**kwargs: Any) -> _FakeAsyncSession:
        sess = _FakeAsyncSession(**kwargs)
        created_sessions.append(sess)
        return sess

    crawler = _make_fake_crawler()
    mw = CurlCffiDownloaderMiddleware(crawler=crawler, session_factory=factory)
    req = Request("https://example.com/static.png", meta={"use_curl_cffi": False})

    result = await mw.process_request(req)
    assert result is None
    assert created_sessions == []


async def test_process_request_passthrough_response_and_session_reuse() -> None:
    created_sessions: list[_FakeAsyncSession] = []

    def factory(**kwargs: Any) -> _FakeAsyncSession:
        sess = _FakeAsyncSession(**kwargs)
        created_sessions.append(sess)
        return sess

    crawler = _make_fake_crawler()
    mw = CurlCffiDownloaderMiddleware(
        crawler=crawler,
        impersonate="chrome",
        timeout=12.0,
        session_factory=factory,
    )

    req1 = Request(
        "https://example.com/api",
        method="POST",
        headers={"X-Token": "abc", "User-Agent": "Scrapy/2.20", "Host": "example.com"},
        cookies={"sid": "s123"},
        body=b'{"page":1}',
        meta={"proxy": "http://127.0.0.1:8888", "download_timeout": 9.5},
    )
    resp1 = await mw.process_request(req1)
    assert isinstance(resp1, HtmlResponse)
    assert resp1.status == 200
    assert resp1.url == "https://example.com/api"
    assert resp1.body == b"<html><body><h1>ok</h1></body></html>"
    assert b"Content-Encoding" not in resp1.headers
    assert resp1.headers[b"X-Test"] == b"1"
    assert req1.meta["curl_cffi_used"] is True
    assert req1.meta["curl_cffi_impersonate"] == "chrome"

    # 校验请求参数透传（默认剔除 Host 与 Scrapy 默认 UA）
    assert len(created_sessions) == 1
    method, url, kwargs = created_sessions[0].calls[0]
    assert method == "POST"
    assert url == "https://example.com/api"
    assert kwargs["headers"] == {"X-Token": "abc"}
    assert kwargs["cookies"] == {"sid": "s123"}
    assert kwargs["data"] == b'{"page":1}'
    assert kwargs["proxy"] == "http://127.0.0.1:8888"
    assert kwargs["timeout"] == 9.5

    # 第二次相同 impersonate 复用同一个 AsyncSession；不同 impersonate 创建独立 Session
    req2 = Request("https://example.com/page2")
    await mw.process_request(req2)
    assert len(created_sessions) == 1

    req3 = Request("https://example.com/page3", meta={"impersonate": "safari"})
    await mw.process_request(req3)
    assert len(created_sessions) == 2
    assert created_sessions[1].impersonate == "safari"
    assert crawler.stats.get_value("curl_cffi/request_count") == 3

    # 关闭释放全部 Session
    await mw.spider_closed()
    assert all(s.closed for s in created_sessions)
    assert mw._sessions == {}


async def test_process_request_timeout_and_retry_compatibility() -> None:
    session = _FakeAsyncSession(impersonate="chrome", timeout=5.0)
    session.next_result = CurlTimeout("read timed out")

    crawler = _make_fake_crawler()
    mw = CurlCffiDownloaderMiddleware(crawler=crawler, session_factory=lambda **_: session)

    with pytest.raises(DownloadTimeoutError):
        await mw.process_request(Request("https://example.com/slow"))
    assert crawler.stats.get_value("curl_cffi/timeout_count") == 1

    # 非超时网络异常原样冒泡，并确认配置已注册进 RETRY_EXCEPTIONS
    session.next_result = RequestsError("connection reset")
    with pytest.raises(RequestsError):
        await mw.process_request(Request("https://example.com/reset"))
    assert crawler.stats.get_value("curl_cffi/exception_count") == 1

    scrapy_settings = build_scrapy_settings("output/test.jsonl")
    assert "curl_cffi.requests.errors.RequestsError" in scrapy_settings["RETRY_EXCEPTIONS"]
    assert (
        scrapy_settings["TWISTED_REACTOR"]
        == "twisted.internet.asyncioreactor.AsyncioSelectorReactor"
    )


def test_crawl_record_jsonl_pipeline_validates_and_dedups(tmp_path: Path) -> None:
    out_file = tmp_path / "movies.jsonl"
    crawler = _make_fake_crawler({"JSONL_OUTPUT_PATH": str(out_file)})
    pipe = CrawlRecordJsonlPipeline.from_crawler(crawler)
    pipe.open_spider()

    raw_item = {
        "source_id": "scrape_ssr1",
        "item_id": "1",
        "url": "https://ssr1.scrape.center/detail/1",
        "title": "  霸王别姬 \n Farewell My Concubine ",
        "content": "评分: 9.5",
    }
    rec = pipe.process_item(raw_item)
    assert rec.title == "霸王别姬 Farewell My Concubine"

    # 清洗后完全一致的重复记录应触发 DropItem
    dup_item = {**raw_item, "title": "霸王别姬 Farewell My Concubine"}
    with pytest.raises(DropItem):
        pipe.process_item(dup_item)

    pipe.close_spider()
    lines = out_file.read_text(encoding="utf-8").strip().splitlines()
    assert len(lines) == 1
    parsed = json.loads(lines[0])
    assert parsed["item_id"] == "1"
    assert len(parsed["dedup_fingerprint"]) == 24
    assert crawler.stats.get_value("pipeline/jsonl_written") == 1
    assert crawler.stats.get_value("pipeline/dedup_dropped") == 1
