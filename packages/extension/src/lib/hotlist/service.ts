/**
 * HotService：三层热榜获取（v5.1）
 *
 *   ① IndexedDB hotSnapshots：10 分钟内且非 force → 直接用（秒开，source: 'cache'）
 *   ② Worker 代理（HOTLIST_WORKER_ORIGIN 非空且未熔断）：4s 超时；失败熔断 5 分钟
 *   ③ 扩展直连六平台 adapter（8s 超时，多源顺序尝试）
 *   ④ 兜底：单平台失败 → 上次成功缓存（≤24h，stale: true）→ 无缓存则空 + error
 *
 * 依赖全部可注入，便于单测；默认实现走 IndexedDB 缓存与全局 fetch。
 */
import {
  HOT_PLATFORM_IDS,
  hotPlatformName,
  type HotBoard,
  type HotItem,
  type HotPlatformId,
} from '@ugaeo/core'
import { getHotSnapshot, saveHotSnapshot } from '../db/hot-snapshots'
import { DIRECT_SOURCES, ensureHotlistHeaderRules } from './adapters'
import {
  HOTLIST_DIRECT_TIMEOUT_MS,
  HOTLIST_FORCE_THROTTLE_MS,
  HOTLIST_PROXY_COOLDOWN_MS,
  HOTLIST_PROXY_TIMEOUT_MS,
  HOTLIST_STALE_MS,
  HOTLIST_TTL_MS,
} from './config'
import { normalizeWorkerOrigin, readEffectiveWorkerOrigin } from './worker-origin'

export interface HotCachePort {
  get(platform: HotPlatformId): Promise<HotBoard | null>
  put(board: HotBoard): Promise<void>
}

export interface FetchLikeResponse {
  ok: boolean
  status: number
  json(): Promise<unknown>
}

export type HotFetchLike = (
  input: string,
  init?: { signal?: AbortSignal; headers?: Record<string, string> }
) => Promise<FetchLikeResponse>

export interface HotServiceDeps {
  fetch?: HotFetchLike
  now?: () => number
  cache?: HotCachePort
  workerOrigin?: string
  ensureHeaderRules?: () => Promise<void>
}

export interface HotFetchOptions {
  force?: boolean
}

const IDB_CACHE: HotCachePort = {
  get: getHotSnapshot,
  put: saveHotSnapshot,
}

const defaultFetch: HotFetchLike = (input, init) =>
  fetch(input, init as RequestInit) as unknown as Promise<FetchLikeResponse>

function normalizePlatforms(input?: HotPlatformId[]): HotPlatformId[] {
  if (!input || !input.length) return [...HOT_PLATFORM_IDS]
  const out: HotPlatformId[] = []
  for (const platform of input) {
    if (HOT_PLATFORM_IDS.includes(platform) && !out.includes(platform)) out.push(platform)
  }
  return out
}

interface ProxyBoard {
  name?: string
  items?: HotItem[]
  fetchedAt?: number
  stale?: boolean
  error?: string
}

export function createHotService(deps: HotServiceDeps = {}) {
  const fetchImpl = deps.fetch || defaultFetch
  const now = deps.now || (() => Date.now())
  const cache = deps.cache || IDB_CACHE
  const ensureHeaderRules = deps.ensureHeaderRules || ensureHotlistHeaderRules

  // v5.2.1：Worker 地址在每次抓取时解析——本机设置（设置 → 平台维护 → 热榜服务）优先，构建默认值兜底；
  // 单测可直接注入 deps.workerOrigin（'' 表示明确关闭 Worker）。
  async function resolveWorkerOrigin(): Promise<string> {
    if (deps.workerOrigin !== undefined) {
      const normalized = normalizeWorkerOrigin(deps.workerOrigin)
      return normalized.ok ? normalized.origin : ''
    }
    return readEffectiveWorkerOrigin()
  }

  let proxyDownUntil = 0
  const lastForceAt = new Map<HotPlatformId, number>()
  const proxyInflight = new Map<string, Promise<Partial<Record<HotPlatformId, HotBoard>>>>()

  async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return await response.json()
    } finally {
      clearTimeout(timer)
    }
  }

  function fetchProxy(workerOrigin: string, platforms: HotPlatformId[], force: boolean): Promise<Partial<Record<HotPlatformId, HotBoard>>> {
    const key = `${workerOrigin}|${platforms.join(',')}|${force ? '1' : '0'}`
    const existing = proxyInflight.get(key)
    if (existing) return existing
    const task = (async () => {
      const query = `platforms=${platforms.join(',')}${force ? '&force=1' : ''}`
      const payload = (await fetchJson(`${workerOrigin}/hot?${query}`, HOTLIST_PROXY_TIMEOUT_MS)) as {
        ok?: boolean
        boards?: Record<string, ProxyBoard>
      }
      const out: Partial<Record<HotPlatformId, HotBoard>> = {}
      for (const platform of platforms) {
        const raw = payload?.boards?.[platform]
        const items = Array.isArray(raw?.items) ? raw!.items! : []
        if (!items.length) continue
        out[platform] = {
          platform,
          name: raw?.name || hotPlatformName(platform),
          items,
          fetchedAt: typeof raw?.fetchedAt === 'number' ? raw!.fetchedAt! : now(),
          source: 'worker',
          ...(raw?.stale ? { stale: true } : {}),
        }
      }
      return out
    })().finally(() => proxyInflight.delete(key))
    proxyInflight.set(key, task)
    return task
  }

  async function fetchDirect(platform: HotPlatformId): Promise<HotBoard> {
    const name = hotPlatformName(platform)
    let lastError = '直连获取失败'
    for (const source of DIRECT_SOURCES[platform] || []) {
      try {
        const payload = await fetchJson(source.url, HOTLIST_DIRECT_TIMEOUT_MS)
        const items = source.parse(payload, 15)
        if (!items.length) throw new Error('热榜为空')
        return { platform, name, items, fetchedAt: now(), source: 'direct' }
      } catch (error) {
        lastError = (error as Error)?.name === 'AbortError' ? '请求超时' : (error as Error)?.message || '抓取失败'
      }
    }
    throw new Error(lastError)
  }

  async function fetchBoards(
    platformsInput?: HotPlatformId[],
    options: HotFetchOptions = {}
  ): Promise<HotBoard[]> {
    const platforms = normalizePlatforms(platformsInput)
    const force = options.force === true
    const t = now()
    const results = new Map<HotPlatformId, HotBoard>()
    const pending: HotPlatformId[] = []

    // ① 本地缓存
    for (const platform of platforms) {
      const cached = await cache.get(platform).catch(() => null)
      if (cached && cached.items.length) {
        const fresh = t - cached.fetchedAt < HOTLIST_TTL_MS
        const lastForce = lastForceAt.get(platform)
        const throttled = force && lastForce !== undefined && t - lastForce < HOTLIST_FORCE_THROTTLE_MS
        if ((!force && fresh) || throttled) {
          results.set(platform, { ...cached, source: 'cache', stale: false })
          continue
        }
      }
      pending.push(platform)
    }
    if (!pending.length) return platforms.map(platform => results.get(platform)!)

    if (force) for (const platform of pending) lastForceAt.set(platform, t)

    // ② Worker 代理（可选：自建 / 企业 / 公共实例，地址可在设置页配置）
    let remaining = [...pending]
    const workerOrigin = await resolveWorkerOrigin()
    if (workerOrigin && t >= proxyDownUntil) {
      try {
        const boards = await fetchProxy(workerOrigin, remaining, force)
        const hit = remaining.filter(platform => Boolean(boards[platform]))
        if (!hit.length && remaining.length) throw new Error('热榜代理未返回数据')
        for (const platform of hit) {
          const board = boards[platform]!
          results.set(platform, board)
          await cache.put(board).catch(() => undefined)
        }
        remaining = remaining.filter(platform => !boards[platform])
      } catch {
        proxyDownUntil = t + HOTLIST_PROXY_COOLDOWN_MS
      }
    }

    // ③ 扩展直连（并发）
    if (remaining.length) await ensureHeaderRules().catch(() => undefined)
    await Promise.all(
      remaining.map(async platform => {
        try {
          const board = await fetchDirect(platform)
          results.set(platform, board)
          await cache.put(board).catch(() => undefined)
        } catch (error) {
          // ④ 失败回上次缓存 / 空结果
          const message = (error as Error)?.message || '抓取失败'
          const cached = await cache.get(platform).catch(() => null)
          if (cached && cached.items.length && t - cached.fetchedAt <= HOTLIST_STALE_MS) {
            results.set(platform, { ...cached, source: 'cache', stale: true, error: message })
          } else {
            results.set(platform, {
              platform,
              name: hotPlatformName(platform),
              items: [],
              fetchedAt: t,
              source: 'direct',
              error: message,
            })
          }
        }
      })
    )

    return platforms.map(
      platform =>
        results.get(platform) || {
          platform,
          name: hotPlatformName(platform),
          items: [],
          fetchedAt: t,
          source: 'direct',
          error: '未获取到数据',
        }
    )
  }

  return {
    fetchBoards,
    /** 仅测试用：重置熔断与 force 节流 */
    resetForTests() {
      proxyDownUntil = 0
      lastForceAt.clear()
      proxyInflight.clear()
    },
  }
}

export const hotService = createHotService()

export function fetchHotBoards(platforms?: HotPlatformId[], options?: HotFetchOptions): Promise<HotBoard[]> {
  return hotService.fetchBoards(platforms, options)
}
