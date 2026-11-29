# 「三分钟唤醒卡片」：Scrape SPA6 (Webpack 动态 Token)

> 用 3 分钟填写此卡片（控制在 30 行以内）。哪怕半年不碰，打开卡片 3 分钟即可完整找回破局思路。

## 1. 目标概览
- **站点 / 案例名称**：Scrape SPA6 电影列表接口（`https://spa6.scrape.center/`）
- **防护类型标签**：`[Webpack 打包 / SHA1+Base64 动态 Token / 本地常驻签名微服务]`
- **复盘日期**：`2026-11-29`

## 2. 风控特征一句话识别
- **触发条件与核心参数**：列表请求 `/api/movie/?limit=10&offset=...&token=...` 需携带动态 `token`（Python 侧按 `page` 页码换算 `offset`），缺失或摘要失配直接返回 `HTTP 401`
- **摘要 / 会话规则**：`SHA1("/api/movie," + ts)` 得到 40 位十六进制摘要，再计算 `Base64(sha1Hex + "," + ts)`（**关键差异**：`spa6` 仅对 `[path, ts]` 算摘要，把 `offset` 拼进去沿用 `spa2` 规则会报 `401`）

## 3. 最快定位切入路径（5 行以内）
1. 抓包过滤列表接口 `https://spa6.scrape.center/api/movie/` 与详情页 `https://spa6.scrape.center/detail/`
2. 在前端定位 `webpackJsonp` 加载器与 `token` 生成入口，导出 `__webpack_require__`
3. 按需裁剪 4 个核心 Webpack 模块：`21bf`（CryptoJS Core）、`df2f`（SHA1）、`27ae`（js-base64）、`c8ba`（Webpack global），体积由 2.65 MB 缩至 28.5 KB

## 4. 核心坑点与工程化要点
- **协议 / 签名坑点**：练习靶场恢复记忆与熟悉新框架；实测确认 `offset` 仅用于 Query 分页而不参与 `spa6` 签名摘要
- **工程化改造要点**：从旧版 `subprocess` 冷启动升级为 Fastify 常驻签名服务（启动预热一次，单次签名 ~0.06 ms）+ `curl_cffi` 异步并发 + `Pydantic v2` 去重落盘 `movies.jsonl`

## 5. 本地一键复现命令
```powershell
# 1. 启动常驻签名微服务
node sign_service/server.js

# 2. 使用隔离的 Python 3.12 运行采集器
uv run python -m spider_lab.cases.w01_spa6.run
```
