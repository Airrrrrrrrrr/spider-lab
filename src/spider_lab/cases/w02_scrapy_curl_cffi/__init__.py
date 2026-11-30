"""W2 周末实战：基于原生 Scrapy (AsyncioSelectorReactor) 的 curl_cffi TLS 指纹下载中间件。"""

from spider_lab.cases.w02_scrapy_curl_cffi.middlewares import CurlCffiDownloaderMiddleware
from spider_lab.cases.w02_scrapy_curl_cffi.pipelines import CrawlRecordJsonlPipeline

__all__ = ["CurlCffiDownloaderMiddleware", "CrawlRecordJsonlPipeline"]
