"""基于 Pydantic v2 CrawlRecord 的 Scrapy 强类型校验、幂等去重与 JSONL 落盘管道。"""

from __future__ import annotations

from pathlib import Path
from typing import Any, TextIO

from scrapy.crawler import Crawler
from scrapy.exceptions import DropItem

from spider_lab.models.record import CrawlRecord


class CrawlRecordJsonlPipeline:
    """将 Spider 产出的原始字典或 CrawlRecord 经由 Pydantic v2 校验去重后写入 JSONL。"""

    def __init__(self, output_path: Path, crawler: Crawler | None = None) -> None:
        self.output_path = output_path
        self.crawler = crawler
        self._fp: TextIO | None = None
        self._seen_fingerprints: set[str] = set()

    @classmethod
    def from_crawler(cls, crawler: Crawler) -> CrawlRecordJsonlPipeline:
        raw_path = crawler.settings.get(
            "JSONL_OUTPUT_PATH",
            "output/w02_scrapy_curl_cffi/ssr1_movies.jsonl",
        )
        return cls(output_path=Path(raw_path), crawler=crawler)

    def open_spider(self) -> None:
        self.output_path.parent.mkdir(parents=True, exist_ok=True)
        self._fp = self.output_path.open("w", encoding="utf-8")
        self._seen_fingerprints.clear()

    def process_item(self, item: Any) -> CrawlRecord:
        record = (
            item if isinstance(item, CrawlRecord) else CrawlRecord.model_validate(dict(item))
        )
        fp = record.dedup_fingerprint
        if fp in self._seen_fingerprints:
            if self.crawler and self.crawler.stats:
                self.crawler.stats.inc_value("pipeline/dedup_dropped")
            raise DropItem(f"Duplicate CrawlRecord fingerprint={fp} item_id={record.item_id}")

        self._seen_fingerprints.add(fp)
        if self._fp is not None:
            self._fp.write(record.model_dump_json() + "\n")
        if self.crawler and self.crawler.stats:
            self.crawler.stats.inc_value("pipeline/jsonl_written")
        return record

    def close_spider(self) -> None:
        if self._fp is not None:
            self._fp.close()
            self._fp = None
