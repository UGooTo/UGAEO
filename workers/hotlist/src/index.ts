/**
 * UG·AEO 热榜聚合 Worker（独立、无状态、无账号依赖）
 *
 * GET /health → { ok, service, platforms, kv, edgeCache, forceIntervalSec }
 * GET /hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=0
 *   → { ok, fetchedAt, boards: { [platform]: { platform, name, items, fetchedAt, source, stale?, error? } } }
 *
 * 面向自建个人 / 企业 / 公共实例（开源后使用人数不确定），缓存与防滥用策略：
 * - fresh 榜单缓存优先走 Cache API（边缘缓存 600s，不占 KV 写额度）；
 * - KV（HOT_KV）只存 last-good（24h，每小时最多写一次）并在边缘缓存不可用时兜底；
 * - force=1 每平台 60 秒内只生效一次，避免公共实例被当成强制刷新放大器；
 * - 未绑定 KV / 无 Cache API 的环境也能工作（退化为实时聚合）。不读取/不返回任何用户数据。
 */
import {
  parse60sV3List,
  parseBaidu,
  parseBilibiliAppTrending,
  parseBilibiliVideos,
  parseDouyin,
  parseToutiao,
  parseWeibo,
  parseZhihu,
} from '../../../packages/core/src/hot/parse'
import { HOT_PLATFORMS } from '../../../packages/core/src/hot/types'
import type { HotItem, HotPlatformId } from '../../../packages/core/src/hot/types'

interface KVLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

export interface Env {
  HOT_KV?: KVLike
  /**
   * 可选：自部署 60s（或自有代理）的 B 站榜单地址，返回 60s v3 数组 [{ id?, title, url? }]
   * Cloudflare 出口访问 api/app.bilibili.com 会被风控 412、60s 公共实例会 403；
   * 不配置时 Worker 端 B 站为空，由扩展在本机直连补位（用户侧六平台仍可用）
   */
  BILI_SOURCE_URL?: string
}

interface UpstreamSource {
  id: string
  url: string
  headers: Record<string, string>
  parse: (payload: unknown, limit?: number) => HotItem[]
}

interface CachedBoard {
  items: HotItem[]
  fetchedAt: number
  source: string
}

interface WorkerBoard {
  platform: HotPlatformId
  name: string
  items: HotItem[]
  fetchedAt: number
  source: string
  stale: boolean
  error?: string
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
const SOURCE_TIMEOUT_MS = 5000
const FRESH_TTL_SEC = 600
const LAST_TTL_SEC = 86400
const MAX_SOURCES_PER_PLATFORM = 4
/** 公共实例防护：force=1 的同平台最小间隔 */
const FORCE_MIN_INTERVAL_MS = 60_000
/** KV last-good 写入节流：每平台每小时最多写一次（6 平台 ≈ 144 次/天，远低于 KV 免费写入上限） */
const LAST_GOOD_WRITE_INTERVAL_MS = 3_600_000
const LIMIT = 15

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'cache-control': 'public, max-age=60',
}

const UPSTREAMS: Record<HotPlatformId, UpstreamSource[]> = {
  weibo: [
    {
      id: 'weibo-ajax',
      url: 'https://weibo.com/ajax/side/hotSearch',
      headers: { Referer: 'https://weibo.com/', 'User-Agent': UA, Accept: 'application/json' },
      parse: parseWeibo,
    },
    {
      id: 'weibo-60s-v3',
      url: 'https://60s.viki.moe/v3/weibo',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      parse: parse60sV3List,
    },
  ],
  douyin: [
    {
      id: 'douyin-web',
      url: 'https://www.douyin.com/aweme/v1/web/hot/search/list/?device_platform=webapp&aid=6383&channel=channel_pc_web&detail_list=1',
      headers: { Referer: 'https://www.douyin.com/', 'User-Agent': UA, Accept: 'application/json' },
      parse: parseDouyin,
    },
    {
      id: 'douyin-60s-v3',
      url: 'https://60s.viki.moe/v3/douyin',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      parse: parse60sV3List,
    },
  ],
  zhihu: [
    {
      id: 'zhihu-api',
      url: 'https://api.zhihu.com/topstory/hot-list?limit=20',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      parse: parseZhihu,
    },
    {
      id: 'zhihu-60s-v3',
      url: 'https://60s.viki.moe/v3/zhihu',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      parse: parse60sV3List,
    },
  ],
  bilibili: [
    // Cloudflare 边缘出口访问 api.bilibili.com 会被风控返回 HTTP 412（2027-01-01 线上实测：search/square、popular、ranking 均 412）
    // 因此优先走 B 站 App 热搜接口 + 60s v3 备用源，官方视频榜接口作为后手
    {
      id: 'bilibili-app-trending',
      url: 'https://app.bilibili.com/x/v2/search/trending/ranking?limit=20',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      parse: parseBilibiliAppTrending,
    },
    {
      id: 'bilibili-60s-v3',
      url: 'https://60s.viki.moe/v3/bili',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      parse: parse60sV3List,
    },
    {
      id: 'bilibili-popular',
      url: 'https://api.bilibili.com/x/web-interface/popular?ps=20&pn=1',
      headers: {
        Referer: 'https://www.bilibili.com/',
        Origin: 'https://www.bilibili.com',
        'User-Agent': UA,
        Accept: 'application/json',
      },
      parse: parseBilibiliVideos,
    },
    {
      id: 'bilibili-ranking',
      url: 'https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all',
      headers: {
        Referer: 'https://www.bilibili.com/',
        Origin: 'https://www.bilibili.com',
        'User-Agent': UA,
        Accept: 'application/json',
      },
      parse: parseBilibiliVideos,
    },
  ],
  baidu: [
    {
      id: 'baidu-board',
      url: 'https://top.baidu.com/api/board?platform=wise&tab=realtime',
      headers: { Referer: 'https://top.baidu.com/', 'User-Agent': UA, Accept: 'application/json' },
      parse: parseBaidu,
    },
  ],
  toutiao: [
    {
      id: 'toutiao-hot',
      url: 'https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc',
      headers: { Referer: 'https://www.toutiao.com/', 'User-Agent': UA, Accept: 'application/json' },
      parse: parseToutiao,
    },
  ],
}

const PLATFORM_NAMES = new Map<string, string>(HOT_PLATFORMS.map(item => [item.id, item.name]))
const inflight = new Map<string, Promise<WorkerBoard>>()
const lastForcedAt = new Map<HotPlatformId, number>()
const lastGoodWrittenAt = new Map<HotPlatformId, number>()

function isPlatform(id: string): id is HotPlatformId {
  return PLATFORM_NAMES.has(id)
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS })
}

async function kvGet(env: Env, key: string): Promise<CachedBoard | null> {
  try {
    const raw = await env.HOT_KV?.get(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CachedBoard
    if (!parsed || !Array.isArray(parsed.items) || !parsed.items.length) return null
    return parsed
  } catch {
    return null
  }
}

async function kvPut(env: Env, key: string, value: CachedBoard, ttl: number): Promise<void> {
  try {
    await env.HOT_KV?.put(key, JSON.stringify(value), { expirationTtl: ttl })
  } catch {
    // KV 写失败不影响本次响应
  }
}

interface EdgeCacheLike {
  match(request: Request): Promise<Response | undefined>
  put(request: Request, response: Response): Promise<void>
}

function edgeCache(): EdgeCacheLike | null {
  try {
    const store = (globalThis as unknown as { caches?: { default?: EdgeCacheLike } }).caches
    return store?.default || null
  } catch {
    return null
  }
}

/** 缓存键必须与当前 Worker 同源（Cache API 只允许同 zone 的地址） */
function edgeKey(origin: string, platform: HotPlatformId): Request {
  return new Request(`${origin}/__hot_cache/${platform}`, { method: 'GET' })
}

async function edgeGet(origin: string, platform: HotPlatformId): Promise<CachedBoard | null> {
  const cache = edgeCache()
  if (!cache) return null
  try {
    const response = await cache.match(edgeKey(origin, platform))
    if (!response) return null
    const parsed = (await response.json()) as CachedBoard
    if (!parsed || !Array.isArray(parsed.items) || !parsed.items.length) return null
    return parsed
  } catch {
    return null
  }
}

async function edgePut(origin: string, platform: HotPlatformId, record: CachedBoard): Promise<void> {
  const cache = edgeCache()
  if (!cache) return
  try {
    await cache.put(
      edgeKey(origin, platform),
      new Response(JSON.stringify(record), {
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': `public, max-age=${FRESH_TTL_SEC}`,
        },
      })
    )
  } catch {
    // 边缘缓存失败不影响本次响应
  }
}

async function fetchSource(source: UpstreamSource): Promise<HotItem[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS)
  try {
    const response = await fetch(source.url, { headers: source.headers, signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const payload = (await response.json()) as unknown
    return source.parse(payload, LIMIT)
  } finally {
    clearTimeout(timer)
  }
}

function sourcesFor(platform: HotPlatformId, env: Env): UpstreamSource[] {
  const base = UPSTREAMS[platform] || []
  if (platform === 'bilibili' && env.BILI_SOURCE_URL) {
    return [
      {
        id: 'bilibili-custom',
        url: env.BILI_SOURCE_URL,
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        parse: parse60sV3List,
      },
      ...base,
    ]
  }
  return base
}

async function loadBoard(
  platform: HotPlatformId,
  env: Env,
  force: boolean,
  nowMs: number,
  origin: string
): Promise<WorkerBoard> {
  const name = PLATFORM_NAMES.get(platform) || platform
  const hasEdge = Boolean(edgeCache())

  if (!force) {
    const freshEdge = await edgeGet(origin, platform)
    if (freshEdge) {
      return { platform, name, items: freshEdge.items, fetchedAt: freshEdge.fetchedAt, source: freshEdge.source, stale: false }
    }
    // 兼容：边缘缓存不可用的运行时，或旧版本写入的 KV fresh
    const freshKv = await kvGet(env, `hot:fresh:${platform}`)
    if (freshKv) {
      if (hasEdge) await edgePut(origin, platform, freshKv)
      return { platform, name, items: freshKv.items, fetchedAt: freshKv.fetchedAt, source: freshKv.source, stale: false }
    }
  }

  let lastError = ''
  const sourceErrors: string[] = []
  for (const source of sourcesFor(platform, env).slice(0, MAX_SOURCES_PER_PLATFORM)) {
    try {
      const items = await fetchSource(source)
      if (!items.length) throw new Error('empty list')
      const record: CachedBoard = { items, fetchedAt: nowMs, source: source.id }
      await edgePut(origin, platform, record)
      // KV 只存 last-good 且每小时最多写一次；fresh 缓存由边缘缓存承担（不占 KV 写额度）
      const writes: Promise<void>[] = []
      if (!hasEdge) writes.push(kvPut(env, `hot:fresh:${platform}`, record, FRESH_TTL_SEC))
      if (nowMs - (lastGoodWrittenAt.get(platform) || 0) >= LAST_GOOD_WRITE_INTERVAL_MS) {
        lastGoodWrittenAt.set(platform, nowMs)
        writes.push(kvPut(env, `hot:last:${platform}`, record, LAST_TTL_SEC))
      }
      if (writes.length) await Promise.all(writes)
      return { platform, name, items, fetchedAt: nowMs, source: source.id, stale: false }
    } catch (error) {
      lastError = (error as Error)?.message || 'fetch failed'
      // 记录每个源的失败原因，方便线上排查是哪一个源被风控 / 超时（多个源用 | 连接）
      sourceErrors.push(`${source.id}:${lastError}`)
    }
  }
  const allErrors = sourceErrors.join(' | ') || lastError

  // 上游全部失败：先用边缘缓存里未过期的数据，再回 KV 的 24 小时 last-good
  const last = (await edgeGet(origin, platform)) || (await kvGet(env, `hot:last:${platform}`))
  if (last) {
    return {
      platform,
      name,
      items: last.items,
      fetchedAt: last.fetchedAt,
      source: last.source,
      stale: true,
      error: allErrors || 'upstream failed',
    }
  }
  return {
    platform,
    name,
    items: [],
    fetchedAt: nowMs,
    source: 'none',
    stale: false,
    error: allErrors || 'no upstream available',
  }
}

function getBoard(
  platform: HotPlatformId,
  env: Env,
  force: boolean,
  nowMs: number,
  origin: string
): Promise<WorkerBoard> {
  // 公共实例防滥用：force=1 每平台至少间隔 60 秒；间隔内的 force 当普通请求处理（走缓存）
  let effectiveForce = force
  if (force) {
    if (nowMs - (lastForcedAt.get(platform) || 0) < FORCE_MIN_INTERVAL_MS) effectiveForce = false
    else lastForcedAt.set(platform, nowMs)
  }
  const key = `${platform}:${effectiveForce ? '1' : '0'}`
  const pending = inflight.get(key)
  if (pending) return pending
  const task = loadBoard(platform, env, effectiveForce, nowMs, origin).finally(() => inflight.delete(key))
  inflight.set(key, task)
  return task
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, OPTIONS',
          'access-control-allow-headers': 'content-type',
        },
      })
    }
    if (request.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405)

    if (url.pathname === '/' || url.pathname === '/health') {
      return json({
        ok: true,
        service: 'ugaeo-hotlist',
        platforms: HOT_PLATFORMS.map(item => item.id),
        kv: Boolean(env.HOT_KV),
        edgeCache: Boolean(edgeCache()),
        forceIntervalSec: Math.round(FORCE_MIN_INTERVAL_MS / 1000),
      })
    }
    if (url.pathname !== '/hot') return json({ ok: false, error: 'not_found' }, 404)

    const requested = (url.searchParams.get('platforms') || '')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean)
    let platforms: HotPlatformId[] = []
    if (requested.length) {
      platforms = [...new Set(requested.filter(isPlatform))]
      if (!platforms.length) return json({ ok: false, error: 'no_valid_platform' }, 400)
    } else {
      platforms = HOT_PLATFORMS.map(item => item.id)
    }
    const force = url.searchParams.get('force') === '1' || url.searchParams.get('force') === 'true'
    const nowMs = Date.now()
    const boards = await Promise.all(platforms.map(platform => getBoard(platform, env, force, nowMs, url.origin)))
    return json({
      ok: true,
      fetchedAt: Date.now(),
      boards: Object.fromEntries(boards.map(board => [board.platform, board])),
    })
  },
}
