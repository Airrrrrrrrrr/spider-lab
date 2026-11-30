"""W2 周末实战启动入口：一键运行 TLS 指纹对照实验与 SSR1 异步采集闭环。

运行方式（在仓库根目录 D:\spider 下）：
    # 默认跑通完整闭环（指纹对照 + SSR1 前 3 页采集落盘）
    uv run python -m spider_lab.cases.w02_scrapy_curl_cffi.run

    # 仅跑 TLS/HTTP2 指纹对照实验
    uv run python -m spider_lab.cases.w02_scrapy_curl_cffi.run --mode compare

    # 仅跑 SSR1 采集（支持 --pages 指定全量页数，或 --update 切换增量 1 页模式）
    uv run python -m spider_lab.cases.w02_scrapy_curl_cffi.run --mode crawl --pages 5
    uv run python -m spider_lab.cases.w02_scrapy_curl_cffi.run --mode crawl --update
"""

from __future__ import annotations

import argparse
from typing import Any

from loguru import logger
from scrapy.crawler import CrawlerProcess
from scrapy.settings import default_settings

from spider_lab.cases.w02_scrapy_curl_cffi.spiders import (
    FingerprintCompareSpider,
    Ssr1MoviesSpider,
)


def build_scrapy_settings(output_jsonl: str) -> dict[str, Any]:
    """构建启用 AsyncioSelectorReactor + CurlCffiDownloaderMiddleware 的现代 Scrapy 配置。"""
    retry_exceptions = list(default_settings.RETRY_EXCEPTIONS)
    curl_err = "curl_cffi.requests.errors.RequestsError"
    if curl_err not in retry_exceptions:
        retry_exceptions.append(curl_err)

    return {
        "BOT_NAME": "spider_lab_w02",
        "LOG_LEVEL": "WARNING",
        "ROBOTSTXT_OBEY": False,
        "CONCURRENT_REQUESTS": 6,
        "DOWNLOAD_TIMEOUT": 15,
        # 核心 1：启用 AsyncioSelectorReactor，让 Twisted 与 Python asyncio 共用事件循环
        "TWISTED_REACTOR": "twisted.internet.asyncioreactor.AsyncioSelectorReactor",
        # 核心 2：挂载 CurlCffiDownloaderMiddleware（权重 580 > RetryMiddleware 550）
        "DOWNLOADER_MIDDLEWARES": {
            "spider_lab.cases.w02_scrapy_curl_cffi.middlewares.CurlCffiDownloaderMiddleware": 580,
        },
        "CURL_CFFI_ENABLED": True,
        "CURL_CFFI_IMPERSONATE": "chrome",
        "CURL_CFFI_TIMEOUT": 15.0,
        "CURL_CFFI_DEFAULT_ENABLED": True,
        # 核心 3：将 curl_cffi 网络异常纳入 Scrapy 原生 RetryMiddleware 重试清单
        "RETRY_ENABLED": True,
        "RETRY_TIMES": 2,
        "RETRY_EXCEPTIONS": retry_exceptions,
        # 核心 4：挂载 Pydantic v2 校验去重 JSONL 管道
        "ITEM_PIPELINES": {
            "spider_lab.cases.w02_scrapy_curl_cffi.pipelines.CrawlRecordJsonlPipeline": 300,
        },
        "JSONL_OUTPUT_PATH": output_jsonl,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="W2 周末实战：Scrapy + curl_cffi 异步中间件验收")
    parser.add_argument(
        "--mode",
        choices=["all", "compare", "crawl"],
        default="all",
        help="执行模式：compare=TLS指纹对比，crawl=SSR1采集，all=全部执行",
    )
    parser.add_argument("--pages", type=int, default=3, help="全量抓取页数（默认 3 页 = 30 条）")
    parser.add_argument("--update", action="store_true", help="开启增量模式（仅抓第 1 页）")
    parser.add_argument(
        "--output",
        default="output/w02_scrapy_curl_cffi/ssr1_movies.jsonl",
        help="SSR1 采集结果 JSONL 落盘路径",
    )
    args = parser.parse_args()

    settings = build_scrapy_settings(output_jsonl=args.output)
    process = CrawlerProcess(settings=settings)

    if args.mode in {"all", "compare"}:
        logger.info("启动实验 1：Scrapy 默认 Twisted vs curl_cffi Chrome TLS/HTTP2 指纹对照...")
        process.crawl(FingerprintCompareSpider)

    if args.mode in {"all", "crawl"}:
        mode_desc = "增量（仅第 1 页）" if args.update else f"全量（前 {args.pages} 页）"
        logger.info(f"启动实验 2：SSR1 电影异步并发采集 [{mode_desc}] -> {args.output}")
        process.crawl(Ssr1MoviesSpider, max_pages=args.pages, update_flag=args.update)

    process.start()
    logger.info("W2 周末实战全部任务执行完成！")


if __name__ == "__main__":
    main()
