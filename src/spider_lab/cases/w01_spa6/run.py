"""W1 周末实战：Scrape SPA6 全链路异步采集脚本框架。

启动前准备：
    1. 终端 1 启动常驻签名微服务：
       node sign_service/server.js
    2. 终端 2 运行本采集脚本：
       uv run python -m spider_lab.cases.w01_spa6.run

目标闭环：
    Fastify (spa6_webpack) 签名
      -> BrowserLikeHttpClient (curl_cffi) + Semaphore + TaskGroup 并发抓 10 页
      -> CrawlRecord (Pydantic v2) 清洗并自动计算 dedup_fingerprint 去重指纹
      -> 落盘 output/w01_spa6/movies.jsonl
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from loguru import logger

from spider_lab.core.http_client import BrowserLikeHttpClient
from spider_lab.core.sign_client import SignServiceClient
from spider_lab.models.record import CrawlRecord

# =============================================================================
# 采集配置常量（按需调整）
# =============================================================================
BASE_API_URL = "https://spa6.scrape.center/api/movie/"
DETAIL_PAGE_PREFIX = "https://spa6.scrape.center/detail/"
SIGN_PROVIDER = "spa6_webpack"
SOURCE_ID = "scrape_spa6"

TOTAL_PAGES = 10
PAGE_SIZE = 10
MAX_CONCURRENCY = 5
OUTPUT_PATH = Path("output/w01_spa6/movies.jsonl")


async def fetch_page(
    page: int,
    sign_client: SignServiceClient,
    http_client: BrowserLikeHttpClient,
    sem: asyncio.Semaphore,
) -> list[dict[str, Any]]:
    """抓取单页电影列表数据，返回该页原始 results 列表。

    TODO（按步骤补全）：
        1. 用 `async with sem:` 包裹整个抓取过程，限制同时在飞的协程数量（背压控制）。
        2. 调用签名微服务获取动态 token 与换算后的 offset：
               sign_res = await sign_client.sign(SIGN_PROVIDER, {"page": page})
               token = sign_res.data["token"]
               offset = sign_res.data["offset"]
        3. 使用 `http_client.get(...)` 请求 `BASE_API_URL`，传入查询参数：
               params={"limit": PAGE_SIZE, "offset": offset, "token": token}
        4. 检查响应状态码（如 `if resp.status_code != 200: raise RuntimeError(...)`），
           解析 `data = resp.json()` 并提取 `results = data.get("results", [])`。
        5. 用 `logger.info(...)` 打印当前页码、获取条数与签名耗时（`sign_res.node_cost_ms`），
           最后 `return results`。
    """
    async with sem:
        sign_res = await sign_client.sign(SIGN_PROVIDER, {"page": page})
        token = sign_res.data["token"]
        offset = sign_res.data["offset"]
        params = {"limit": PAGE_SIZE, "offset": offset, "token": token}
        resp = await http_client.get(BASE_API_URL, params=params)
        if resp.status_code != 200:
            raise RuntimeError(resp.text)
        data = resp.json()
        results = data["results"]
        logger.info(f"当前页码为{page}，获取{len(results)}条记录，签名耗时为{sign_res.node_cost_ms}。")
        return results



def parse_movie_to_record(item: dict[str, Any]) -> CrawlRecord:
    """将 spa6 接口单条原始电影字典清洗为标准 CrawlRecord 模型。

    实测 spa6 接口单条电影 JSON 结构参考：
        {
            "id": 1,
            "name": "霸王别姬",
            "alias": "Farewell My Concubine",
            "cover": "https://p0.meituan.net/movie/....jpg",
            "categories": ["剧情", "爱情"],
            "published_at": "1993-07-26",
            "minute": 171,
            "score": 9.5,
            "regions": ["中国内地", "中国香港"]
        }

    TODO（按步骤补全）：
        1. 取出 `movie_id = str(item["id"])`，拼出详情页链接 `f"{DETAIL_PAGE_PREFIX}{movie_id}"`。
        2. 组装 `CrawlRecord(...)`：
           - source_id: SOURCE_ID
           - item_id: movie_id
           - url: 详情页链接
           - title: item["name"]（CrawlRecord 会自动触发 @field_validator 清洗多余空白）
           - content: 可拼一段摘要，例如别名/分类/地区/评分，方便后续语料检索
           - publish_time: item.get("published_at")
           - attachments: 如果有 cover，可放入 `[item["cover"]]`
           - raw_extra: 保存 score、minute、categories、regions、alias 等扩展字段
        3. 直接 `return record`（`dedup_fingerprint` 是 @computed_field，会自动算好）。
    """
    movie_id = str(item["id"])
    url = f"{DETAIL_PAGE_PREFIX}{movie_id}"
    title = item["name"]
    alias = item.get("alias") or ""
    minute = item.get("minute")
    content = f"{alias}-{minute}分钟" if alias else f"{minute}分钟"
    publish_time = item.get("published_at")
    attachments = [item["cover"]] if item.get("cover") else []
    raw_extra = {
        "alias": alias,
        "categories": item.get("categories", []),
        "regions": item.get("regions", []),
        "minute": minute,
        "score": item.get("score"),
    }
    raw_record = {
        "source_id": SOURCE_ID,
        "item_id": movie_id,
        "url": url,
        "title": title,
        "content": content,
        "publish_time": publish_time,
        "attachments": attachments,
        "raw_extra": raw_extra,
    }
    return CrawlRecord(**raw_record)


def save_records_jsonl(records: list[CrawlRecord], output_path: Path) -> int:
    """按 dedup_fingerprint 去重并将 CrawlRecord 列表逐行写入 JSONL 文件。

    TODO（按步骤补全）：
        1. 确保父目录存在：`output_path.parent.mkdir(parents=True, exist_ok=True)`。
        2. 准备去重集合 `seen: set[str] = set()` 和计数器 `written = 0`。
        3. 以 `utf-8` 编码打开 `output_path`（写入模式 `"w"`）：
           - 遍历 `records`，若 `record.dedup_fingerprint in seen` 则跳过；
           - 否则加入 `seen`，写入 `record.model_dump_json() + "\\n"`，并令 `written += 1`。
           （小提示：Pydantic v2 的 `model_dump_json()` 会自动把 `computed_field`
            里的 `dedup_fingerprint` 和 `datetime` 序列化成标准 JSON 字符串！）
        4. 返回实际写入条数 `written`。
    """
    output_path.parent.mkdir(parents=True, exist_ok=True)
    seen: set[str] = set()
    written = 0
    with output_path.open(mode="w", encoding="utf-8") as f:
        for record in records:
            if record.dedup_fingerprint in seen:
                continue
            f.write(record.model_dump_json() + "\n")
            seen.add(record.dedup_fingerprint)
            written += 1
    return written


async def main() -> None:
    """串联 W1 周末实战主流程。

    TODO（按步骤补全）：
        1. 使用异步上下文同时托管两个客户端连接池（可参考 w01_rpc_benchmark/run_demo.py）：
               async with (
                   SignServiceClient() as sign_client,
                   BrowserLikeHttpClient(impersonate="chrome") as http_client,
               ):
        2. 先调用 `health = await sign_client.health()` 确认本地 Fastify 服务已启动，
           并打日志提示（如果连不上，提醒自己先在另一个终端跑 `node sign_service/server.js`）。
        3. 创建并发阀门 `sem = asyncio.Semaphore(MAX_CONCURRENCY)`，
           并用 `async with asyncio.TaskGroup() as tg:` 提交 1 ~ TOTAL_PAGES 的采集任务：
               tasks = [
                   tg.create_task(fetch_page(page, sign_client, http_client, sem))
                   for page in range(1, TOTAL_PAGES + 1)
               ]
        4. TaskGroup 退出后（所有页都已抓完），把 `[item for t in tasks for item in t.result()]`
           逐条传给 `parse_movie_to_record(item)` 得到 `records`。
        5. 调用 `written = save_records_jsonl(records, OUTPUT_PATH)` 落盘，
           打印最终汇总日志（共抓取条数、去重落盘条数、输出文件路径）。
    """
    async with (
        SignServiceClient() as sign_client,
        BrowserLikeHttpClient(impersonate="chrome") as http_client,
    ):
        health = await sign_client.health()
        logger.info(f"签名服务就绪: {health}")

        sem = asyncio.Semaphore(MAX_CONCURRENCY)
        async with asyncio.TaskGroup() as tg:
            tasks = [
                tg.create_task(fetch_page(page, sign_client, http_client, sem))
                for page in range(1, TOTAL_PAGES + 1)
            ]

        raw_items = [item for task in tasks for item in task.result()]
        records = [parse_movie_to_record(item) for item in raw_items]
        written = save_records_jsonl(records, OUTPUT_PATH)
        logger.success(
            f"共抓取 {len(raw_items)} 条，去重后成功保存 {written} 条记录 -> {OUTPUT_PATH}"
        )



if __name__ == "__main__":
    asyncio.run(main())
