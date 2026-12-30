/**
 * 热榜抓取（总控台「今日热点」与后续「热点雷达」共用）
 *
 * 数据来自开源热榜项目 60s（https://github.com/vikiboss/60s）的公开接口：
 * 微博 / 抖音 / 知乎 三个源已验证，其余平台等「热点雷达」正式接入时再补。
 * 约定：失败不抛错——优先回上次缓存（标记 stale），其次返回空列表并带错误说明，
 * 界面据此展示重试，不让整块面板白屏。
 */
export type HotPlatformId = 'weibo' | 'douyin' | 'zhihu'

export interface HotPlatformMeta {
  id: HotPlatformId
  name: string
  endpoint: string
}

export const HOT_PLATFORMS: HotPlatformMeta[] = [
  { id: 'weibo', name: '微博', endpoint: 'https://60s.viki.moe/v2/weibo' },
  { id: 'douyin', name: '抖音', endpoint: 'https://60s.viki.moe/v2/douyin' },
  { id: 'zhihu', name: '知乎', endpoint: 'https://60s.viki.moe/v2/zhihu' },
]

export interface HotItem {
  rank: number
  title: string
  /** 热度文案，如 60万 / 420 万热度；源没有提供时为空 */
  heat?: string
  url?: string
}

export interface HotBoard {
  platform: HotPlatformId
  name: string
  items: HotItem[]
  fetchedAt: number
  /** 本次抓取失败、返回的是旧缓存 */
  stale?: boolean
  error?: string
}

export const HOTLIST_TTL_MS = 10 * 60 * 1000
const FETCH_TIMEOUT_MS = 8000
const CACHE_PREFIX = 'hotlistCache:'

function trimZero(text: string): string {
  return text.replace(/\.0$/, '')
}

/** 把热榜数值转成「60万 / 1.2亿」这类紧凑文案；无法识别返回 undefined */
export function formatHeat(value: unknown): string | undefined {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n <= 0) return undefined
  if (n >= 100000000) return `${trimZero((n / 100000000).toFixed(1))}亿`
  if (n >= 10000) return `${trimZero((n / 10000).toFixed(1))}万`
  return String(Math.round(n))
}

/** 解析 60s 热榜的 data[]：兼容 hot_value 数值与 hot_value_desc 文本两种热度字段 */
export function parseHotItems(raw: unknown, limit = 15): HotItem[] {
  const list = Array.isArray(raw) ? raw : []
  const out: HotItem[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const title = String(record.title || '').trim()
    if (!title) continue
    const desc = typeof record.hot_value_desc === 'string' ? record.hot_value_desc.trim() : ''
    const heat = desc || formatHeat(record.hot_value)
    const url = typeof record.link === 'string' && record.link.trim() ? record.link.trim() : undefined
    out.push({
      rank: out.length + 1,
      title,
      ...(heat ? { heat } : {}),
      ...(url ? { url } : {}),
    })
    if (out.length >= limit) break
  }
  return out
}

interface HotCacheRecord {
  items: HotItem[]
  fetchedAt: number
}

function storageArea(): chrome.storage.LocalStorageArea | null {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) return chrome.storage.local
  } catch {
    // 非扩展环境（如单测）没有 chrome.storage，按无缓存处理
  }
  return null
}

async function readCache(platform: HotPlatformId): Promise<HotCacheRecord | null> {
  const area = storageArea()
  if (!area) return null
  try {
    const key = `${CACHE_PREFIX}${platform}`
    const got = await area.get(key)
    const record = got?.[key] as HotCacheRecord | undefined
    if (record && Array.isArray(record.items) && record.items.length) return record
  } catch {
    // 读取缓存失败不影响在线抓取
  }
  return null
}

async function writeCache(platform: HotPlatformId, record: HotCacheRecord): Promise<void> {
  const area = storageArea()
  if (!area) return
  try {
    await area.set({ [`${CACHE_PREFIX}${platform}`]: record })
  } catch {
    // 写缓存失败只影响下次是否复用，不影响本次结果
  }
}

export async function fetchHotBoard(
  platform: HotPlatformMeta,
  options: { force?: boolean; now?: number } = {}
): Promise<HotBoard> {
  const now = options.now ?? Date.now()
  const cache = await readCache(platform.id)
  if (!options.force && cache && now - cache.fetchedAt < HOTLIST_TTL_MS) {
    return { platform: platform.id, name: platform.name, items: cache.items, fetchedAt: cache.fetchedAt }
  }
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
    let response: Response
    try {
      response = await fetch(platform.endpoint, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      })
    } finally {
      clearTimeout(timer)
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const json = (await response.json()) as { data?: unknown }
    const items = parseHotItems(json?.data)
    if (!items.length) throw new Error('热榜返回为空')
    await writeCache(platform.id, { items, fetchedAt: now })
    return { platform: platform.id, name: platform.name, items, fetchedAt: now }
  } catch (error) {
    const message = (error as Error)?.name === 'AbortError' ? '请求超时' : (error as Error).message || '抓取失败'
    if (cache?.items?.length) {
      return {
        platform: platform.id,
        name: platform.name,
        items: cache.items,
        fetchedAt: cache.fetchedAt,
        stale: true,
        error: message,
      }
    }
    return { platform: platform.id, name: platform.name, items: [], fetchedAt: now, error: message }
  }
}

export async function fetchHotBoards(
  platforms: HotPlatformMeta[] = HOT_PLATFORMS,
  options: { force?: boolean; now?: number } = {}
): Promise<HotBoard[]> {
  return Promise.all(platforms.map(platform => fetchHotBoard(platform, options)))
}
