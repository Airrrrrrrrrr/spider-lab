"""W2 周末实战 Spiders：TLS/HTTP2 指纹对照实验 + SSR1 真实靶场采集闭环。"""

from __future__ import annotations

import json
import re
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Any

import scrapy
from loguru import logger
from scrapy.http import Request, Response

TLS_PROBE_URL = "https://tls.browserleaks.com/json"
SSR1_BASE_URL = "https://ssr1.scrape.center"


class FingerprintCompareSpider(scrapy.Spider):
    """对比 Scrapy 默认 Twisted 下载器与 CurlCffiDownloaderMiddleware 的 TLS 指纹差异。"""

    name = "w02_tls_compare"
    custom_settings = {
        "ITEM_PIPELINES": {},
        "CONCURRENT_REQUESTS": 2,
    }

    def __init__(
        self,
        output_path: str = "output/w02_scrapy_curl_cffi/tls_compare.json",
        *args: Any,
        **kwargs: Any,
    ) -> None:
        super().__init__(*args, **kwargs)
        self.output_path = Path(output_path)
        self.results: dict[str, dict[str, Any]] = {}

    async def start(self) -> AsyncIterator[Request]:
        # 两条请求目标 URL 完全相同，需显式 dont_filter=True 避免被默认 RFPDupeFilter 去重
        yield Request(
            url=TLS_PROBE_URL,
            callback=self.parse_fingerprint,
            dont_filter=True,
            meta={"use_curl_cffi": False, "label": "scrapy_default_twisted"},
        )
        yield Request(
            url=TLS_PROBE_URL,
            callback=self.parse_fingerprint,
            dont_filter=True,
            meta={"use_curl_cffi": True, "impersonate": "chrome", "label": "curl_cffi_chrome"},
        )

    def parse_fingerprint(self, response: Response) -> None:
        label = str(response.meta["label"])
        data = response.json()
        summary = {
            "curl_cffi_used": bool(response.meta.get("curl_cffi_used", False)),
            "status": response.status,
            "user_agent": data.get("user_agent"),
            "ja3_hash": data.get("ja3_hash"),
            "ja4": data.get("ja4"),
            "akamai_hash": data.get("akamai_hash"),
            "akamai_text": data.get("akamai_text"),
        }
        self.results[label] = summary
        logger.info(
            f"[TLS 对比 | {label}] JA3={summary['ja3_hash']} | JA4={summary['ja4']} | "
            f"Akamai={summary['akamai_hash']} | UA={summary['user_agent']}"
        )

    def closed(self, reason: str) -> None:
        self.output_path.parent.mkdir(parents=True, exist_ok=True)
        self.output_path.write_text(
            json.dumps(self.results, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        default_fp = self.results.get("scrapy_default_twisted", {})
        chrome_fp = self.results.get("curl_cffi_chrome", {})
        if default_fp and chrome_fp:
            ja3_changed = default_fp.get("ja3_hash") != chrome_fp.get("ja3_hash")
            ja4_changed = default_fp.get("ja4") != chrome_fp.get("ja4")
            logger.info(
                f"[TLS 对比总结] JA3 指纹已切换={ja3_changed} | JA4 指纹已切换={ja4_changed} | "
                f"报告已落盘: {self.output_path}"
            )


class Ssr1MoviesSpider(scrapy.Spider):
    """基于 CurlCffiDownloaderMiddleware 的 SSR1 电影列表异步采集 Spider（支持全量/增量开关）。"""

    name = "w02_ssr1_movies"

    def __init__(
        self,
        max_pages: int = 3,
        update_flag: bool = False,
        *args: Any,
        **kwargs: Any,
    ) -> None:
        super().__init__(*args, **kwargs)
        self.update_flag = str(update_flag).lower() in {"1", "true", "yes"}
        # 增量模式仅扫描最新第 1 页；全量模式按 max_pages 并发抓取
        self.target_pages = 1 if self.update_flag else max(1, int(max_pages))

    async def start(self) -> AsyncIterator[Request]:
        for page in range(1, self.target_pages + 1):
            yield Request(
                url=f"{SSR1_BASE_URL}/page/{page}",
                callback=self.parse_list,
                meta={"page": page, "use_curl_cffi": True, "impersonate": "chrome"},
            )

    def parse_list(self, response: Response) -> Iterator[dict[str, Any]]:
        page = response.meta.get("page", 1)
        cards = response.css("div.el-card.item")
        logger.info(
            f"[SSR1] page={page} | status={response.status} | "
            f"curl_cffi={response.meta.get('curl_cffi_used', False)} | cards={len(cards)}"
        )

        for card in cards:
            href = card.css("a.name::attr(href)").get(default="").strip()
            title = card.css("a.name h2::text").get(default="").strip()
            if not href or not title:
                continue

            match = re.search(r"/detail/(\d+)", href)
            item_id = match.group(1) if match else href.strip("/")
            detail_url = response.urljoin(href)
            cover = card.css("img.cover::attr(src)").get(default="").strip()
            raw_cats = card.css("div.categories button span::text").getall()
            categories = [c.strip() for c in raw_cats if c.strip()]
            raw_info = card.css("div.info span::text").getall()
            info_texts = [t.strip() for t in raw_info if t.strip() and t.strip() != "/"]
            score = card.css("p.score::text").get(default="").strip()

            publish_time = None
            for txt in info_texts:
                m_date = re.search(r"\d{4}-\d{2}-\d{2}", txt)
                if m_date:
                    publish_time = m_date.group(0)
                    break

            summary_parts = []
            if categories:
                summary_parts.append(f"类型: {'/'.join(categories)}")
            if info_texts:
                summary_parts.append(f"信息: {' | '.join(info_texts)}")
            if score:
                summary_parts.append(f"评分: {score}")

            yield {
                "source_id": "scrape_ssr1",
                "item_id": item_id,
                "url": detail_url,
                "title": title,
                "content": " ; ".join(summary_parts),
                "publish_time": publish_time,
                "attachments": [cover] if cover else [],
                "raw_extra": {
                    "page": page,
                    "categories": categories,
                    "info": info_texts,
                    "score": score,
                    "curl_cffi_impersonate": response.meta.get("curl_cffi_impersonate"),
                },
            }
