/**
 * UG·AEO 热榜聚合 Worker（独立、无状态、无账号依赖）
 *
 * GET /health → { ok, service, platforms, kv }
 * GET /hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=0
 *   → { ok, fetchedAt, boards: { [platform]: { platform, name, items, fetchedAt, source, stale?, error? } } }
 *
 * 每平台按上游优先级试源（5s 超时，最多 2 源），解析统一成 HotItem[]；
 * KV 绑定 HOT_KV 时写 hot:fresh:{platform}（TTL 600s）与 hot:last:{platform}（TTL 24h），
 * 未绑定 KV 也能工作（直接实时聚合）。不读取/不返回任何用户数据。
 */
import {
  parse60s,
  parseBaidu,
  parseBilibili,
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
const MAX_SOURCES_PER_PLATFORM = 2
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
      id: 'weibo-60s',
      url: 'https://60s.viki.moe/v2/weibo',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      parse: parse60s,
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
      id: 'douyin-60s',
      url: 'https://60s.viki.moe/v2/douyin',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      parse: parse60s,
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
      id: 'zhihu-60s',
      url: 'https://60s.viki.moe/v2/zhihu',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      parse: parse60s,
    },
  ],
  bilibili: [
    {
      id: 'bilibili-search',
      url: 'https://api.bilibili.com/x/web-interface/search/square?limit=20',
      headers: { Referer: 'https://www.bilibili.com/', 'User-Agent': UA, Accept: 'application/json' },
      parse: parseBilibili,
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

async function loadBoard(platform: HotPlatformId, env: Env, force: boolean): Promise<WorkerBoard> {
  const name = PLATFORM_NAMES.get(platform) || platform
  if (!force) {
    const fresh = await kvGet(env, `hot:fresh:${platform}`)
    if (fresh) {
      return { platform, name, items: fresh.items, fetchedAt: fresh.fetchedAt, source: fresh.source, stale: false }
    }
  }

  let lastError = ''
  for (const source of UPSTREAMS[platform].slice(0, MAX_SOURCES_PER_PLATFORM)) {
    try {
      const items = await fetchSource(source)
      if (!items.length) throw new Error('empty list')
      const now = Date.now()
      const record: CachedBoard = { items, fetchedAt: now, source: source.id }
      await Promise.all([
        kvPut(env, `hot:fresh:${platform}`, record, FRESH_TTL_SEC),
        kvPut(env, `hot:last:${platform}`, record, LAST_TTL_SEC),
      ])
      return { platform, name, items, fetchedAt: now, source: source.id, stale: false }
    } catch (error) {
      lastError = (error as Error)?.message || 'fetch failed'
    }
  }

  const last = await kvGet(env, `hot:last:${platform}`)
  if (last) {
    return {
      platform,
      name,
      items: last.items,
      fetchedAt: last.fetchedAt,
      source: last.source,
      stale: true,
      error: lastError || 'upstream failed',
    }
  }
  return {
    platform,
    name,
    items: [],
    fetchedAt: Date.now(),
    source: 'none',
    stale: false,
    error: lastError || 'no upstream available',
  }
}

function getBoard(platform: HotPlatformId, env: Env, force: boolean): Promise<WorkerBoard> {
  const key = `${platform}:${force ? '1' : '0'}`
  const pending = inflight.get(key)
  if (pending) return pending
  const task = loadBoard(platform, env, force).finally(() => inflight.delete(key))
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
      })
    }
    if (url.pathname !== '/hot') return json({ ok: false, error: 'not_found' }, 404)

    const requested = (url.searchParams.get('platforms') || '')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean)
    let platforms: HotPlatformId[] = []
    if (requested.length) {
      platforms = requested.filter(isPlatform)
      if (!platforms.length) return json({ ok: false, error: 'no_valid_platform' }, 400)
    } else {
      platforms = HOT_PLATFORMS.map(item => item.id)
    }
    const force = url.searchParams.get('force') === '1' || url.searchParams.get('force') === 'true'
    const boards = await Promise.all(platforms.map(platform => getBoard(platform, env, force)))
    return json({
      ok: true,
      fetchedAt: Date.now(),
      boards: Object.fromEntries(boards.map(board => [board.platform, board])),
    })
  },
}
