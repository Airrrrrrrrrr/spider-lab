/**
 * 【W1 周末实战槽位 1】：Scrape SPA6 Webpack 动态 token 签名模块
 *
 * 迁移自旧仓库 Airrrrrrrrrr/spider/Scrape/spa/js/spa6_webpack.js
 * 工程化改造要点：
 * 1. Webpack 按需裁剪：将原 49,056 行 (2.65 MB) 整包裁剪为仅保留 4 个核心模块 (21bf/df2f/27ae/c8ba)；
 * 2. 服务启动预热：Webpack 加载器与模块实例在模块加载时初始化一次并常驻内存，彻底告别 subprocess 冷启动；
 * 3. 统一契约入参：兼容 { page: 1 } 与 { path: "/api/movie", offset: 0 } 两种调用方式，返回 { token, path, offset, ts }。
 */

'use strict';

const { createWebpackRequire } = require('./spa6_webpack_bundle');

// 启动时一次性初始化 Webpack 加载器并缓存核心加密模块（常驻内存，零重复解析开销）
const webpackRequire = createWebpackRequire();
webpackRequire('df2f'); // 向 21bf (CryptoJS Core) 注册 SHA1 算法
const CryptoJS = webpackRequire('21bf');
const { Base64 } = webpackRequire('27ae');

/**
 * 对应原 spa6 前端 _0x456254 签名函数：
 *   1. 将所有业务参数与秒级时间戳拼成逗号分隔字符串并计算 SHA1 十六进制摘要
 *   2. 将「摘要,时间戳」整体做 Base64 编码得到最终 token
 *
 * @param {...(string|number)} args
 */
function generateToken(...args) {
  const ts = String(Math.round(Date.now() / 1000));
  const raw = [...args, ts].join(',');
  const sha1Hex = CryptoJS.SHA1(raw).toString(CryptoJS.enc.Hex);
  const token = Base64.encode([sha1Hex, ts].join(','));
  return { token, ts };
}

/**
 * 解析并校验 Python 侧传入的 payload，兼容以下两种契约：
 *   - { page: 1, limit?: 10 }          -> path="/api/movie", offset=(page-1)*limit
 *   - { path?: "/api/movie", offset: 0 } -> path, offset
 *
 * @param {Record<string, any>} payload
 */
function normalizeInput(payload) {
  const path = typeof payload.path === 'string' && payload.path.trim()
    ? payload.path.trim()
    : '/api/movie';

  const hasOffset = payload.offset !== undefined && payload.offset !== null;
  const hasPage = payload.page !== undefined && payload.page !== null;

  if (hasOffset) {
    const offset = Number(payload.offset);
    if (!Number.isInteger(offset) || offset < 0) {
      throw new Error(`非法 offset 参数: ${payload.offset}（需为 >= 0 的整数）`);
    }
    return { path, offset };
  }

  if (hasPage) {
    const page = Number(payload.page);
    const limit = payload.limit !== undefined && payload.limit !== null ? Number(payload.limit) : 10;
    if (!Number.isInteger(page) || page < 1) {
      throw new Error(`非法 page 参数: ${payload.page}（需为 >= 1 的整数）`);
    }
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error(`非法 limit 参数: ${payload.limit}（需为 >= 1 的整数）`);
    }
    return { path, offset: (page - 1) * limit };
  }

  // 列表接口默认 offset=0；详情接口（如 /api/movie/<id>）不传 offset
  return { path, offset: path === '/api/movie' ? 0 : null };
}

/**
 * Fastify 统一签名入口：POST /sign/spa6_webpack
 *
 * 注意实测契约差异：
 *   - spa6 服务端校验 token 时只对 [path, ts] 做 SHA1 摘要（把 offset 拼进摘要会返回 401）；
 *   - 但入参仍兼容 { page: 1 } 与 { path, offset }，并把换算后的 offset 一并返回，方便 Python 侧拼装分页 Query。
 *
 * @param {Record<string, any>} payload
 */
async function sign(payload = {}) {
  const { path, offset } = normalizeInput(payload);
  const { token, ts } = generateToken(path);

  return {
    token,
    path,
    offset,
    ts,
  };
}

module.exports = {
  description: 'Scrape SPA6 Webpack 动态 token 签名模块（按需裁剪 4 模块常驻版）',
  sign,
};
