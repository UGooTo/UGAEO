/**
 * 热榜服务地址（Worker Origin）的运行时配置（v5.2.1）
 *
 * 产品定位：开源、面向个人 / 企业 / 公司，使用人数不确定。
 * 因此热榜 Worker 不能写死成某个人的地址：
 * - 开源分发默认：不配置（构建常量 HOTLIST_WORKER_ORIGIN 为空），走扩展直连 + 本机缓存；
 * - 使用者可在「设置 → 平台维护 → 热榜服务」填自建 Worker、公司内部实例或社区公共实例；
 * - 企业 / 官方定制构建可以在 config.ts 预置默认地址，本机设置永远优先于构建默认值。
 */
import { HOTLIST_WORKER_ORIGIN } from './config'

export const WORKER_ORIGIN_STORAGE_KEY = 'ugaeo_hotlist_worker_origin'

export interface WorkerOriginStorage {
  get(): Promise<string | undefined>
  set(value: string | null): Promise<void>
}

export type WorkerOriginResult = { ok: true; origin: string } | { ok: false; error: string }

/**
 * 规整地址：空串 = 不走 Worker；必须 https（仅 localhost / 127.0.0.1 允许 http 便于本机调试）；
 * 去掉结尾斜杠；拒绝带账号密码的地址。
 */
export function normalizeWorkerOrigin(input: string): WorkerOriginResult {
  const raw = (input || '').trim()
  if (!raw) return { ok: true, origin: '' }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, error: '地址格式不对，请填写以 https:// 开头的完整地址' }
  }
  const localHttp = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  if (url.protocol !== 'https:' && !localHttp) {
    return { ok: false, error: '热榜服务地址必须用 https://（仅本机调试允许 http://localhost）' }
  }
  if (url.username || url.password) {
    return { ok: false, error: '地址里不要带账号密码' }
  }
  const pathname = url.pathname.replace(/\/+$/, '')
  return { ok: true, origin: `${url.protocol}//${url.host}${pathname}` }
}

const defaultStorage: WorkerOriginStorage = {
  async get() {
    try {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) return undefined
      const stored = await chrome.storage.local.get(WORKER_ORIGIN_STORAGE_KEY)
      const value = stored?.[WORKER_ORIGIN_STORAGE_KEY]
      return typeof value === 'string' ? value : undefined
    } catch {
      return undefined
    }
  },
  async set(value) {
    try {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) return
      if (value === null) await chrome.storage.local.remove(WORKER_ORIGIN_STORAGE_KEY)
      else await chrome.storage.local.set({ [WORKER_ORIGIN_STORAGE_KEY]: value })
    } catch {
      // 存储失败不抛出：热榜服务地址只是可选增强，不影响直连
    }
  },
}

/** 构建期默认值（企业 / 官方定制构建可预置；开源分发默认为空） */
export function builtinWorkerOrigin(): string {
  const normalized = normalizeWorkerOrigin(HOTLIST_WORKER_ORIGIN)
  return normalized.ok ? normalized.origin : ''
}

/**
 * 当前生效的 Worker 地址（优先级：本机设置 > 构建期默认 > 空 = 直连）
 */
export async function readEffectiveWorkerOrigin(storage: WorkerOriginStorage = defaultStorage): Promise<string> {
  const stored = await storage.get()
  if (stored !== undefined) {
    const normalized = normalizeWorkerOrigin(stored)
    if (normalized.ok && normalized.origin) return normalized.origin
  }
  return builtinWorkerOrigin()
}

/** 本机是否显式设置过（undefined = 没有设置过，用构建默认/直连） */
export async function readStoredWorkerOrigin(storage: WorkerOriginStorage = defaultStorage): Promise<string | undefined> {
  const stored = await storage.get()
  if (stored === undefined) return undefined
  const normalized = normalizeWorkerOrigin(stored)
  return normalized.ok && normalized.origin ? normalized.origin : undefined
}

export type SaveWorkerOriginResult = { ok: true; origin: string } | { ok: false; error: string }

/** 保存本机设置；空串或 null = 清除本机设置，回退到构建默认值 */
export async function saveWorkerOrigin(
  input: string,
  storage: WorkerOriginStorage = defaultStorage
): Promise<SaveWorkerOriginResult> {
  const normalized = normalizeWorkerOrigin(input)
  if (!normalized.ok) return normalized
  if (!normalized.origin) {
    await storage.set(null)
    return { ok: true, origin: builtinWorkerOrigin() }
  }
  await storage.set(normalized.origin)
  return { ok: true, origin: normalized.origin }
}

export interface WorkerProbeResult {
  ok: boolean
  platforms?: number
  kv?: boolean
  edgeCache?: boolean
  error?: string
}

type ProbeFetch = (
  input: string,
  init?: { signal?: AbortSignal }
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

/** 测试连接：请求 `${origin}/health`，确认对方确实是热榜 Worker */
export async function probeWorkerOrigin(origin: string, fetchImpl: ProbeFetch = (input, init) => fetch(input, init as RequestInit)): Promise<WorkerProbeResult> {
  const normalized = normalizeWorkerOrigin(origin)
  if (!normalized.ok) return { ok: false, error: normalized.error }
  if (!normalized.origin) return { ok: false, error: '还没有填写地址' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    const response = await fetchImpl(`${normalized.origin}/health`, { signal: controller.signal })
    if (!response.ok) return { ok: false, error: `服务返回 HTTP ${response.status}` }
    const payload = (await response.json()) as Record<string, unknown>
    if (payload?.service !== 'ugaeo-hotlist') {
      return { ok: false, error: '这个地址不是热榜服务（/health 返回不匹配）' }
    }
    return {
      ok: true,
      platforms: Array.isArray(payload.platforms) ? payload.platforms.length : 0,
      kv: Boolean(payload.kv),
      edgeCache: Boolean(payload.edgeCache),
    }
  } catch (error) {
    const name = (error as Error)?.name
    return { ok: false, error: name === 'AbortError' ? '连接超时（6 秒）' : (error as Error)?.message || '连接失败' }
  } finally {
    clearTimeout(timer)
  }
}
