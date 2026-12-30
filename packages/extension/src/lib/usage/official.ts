/**
 * 官方平台用量接口（M6 预留契约）
 *
 * GET {AI_BASE_URL}/ugaeo/usage   Header: Authorization: Bearer <user api key>
 * 200 { quota?: { used, remaining?, unit }, month?: { used, limit? }, recent?: [...] }
 *
 * 接口没部署（404）或失败时绝不报错：返回 ok:false，界面继续显示本地账本并标「本机统计」。
 * 成功结果缓存 24 小时，避免每次打开设置都请求。
 */
import { AI_BASE_URL } from '@ugaeo/core'

export const OFFICIAL_USAGE_CACHE_KEY = 'officialUsageCache'
const CACHE_TTL = 24 * 3600 * 1000

export interface OfficialUsageData {
  quota?: { used: number; remaining?: number; unit: 'tokens' | 'cny' }
  month?: { used: number; limit?: number }
  recent?: Array<{ at: number; model: string; prompt_tokens: number; completion_tokens: number; cost?: number }>
}

export interface OfficialUsageResult {
  ok: boolean
  data?: OfficialUsageData
  fetchedAt?: number
  error?: string
  status?: number
}

export async function fetchOfficialUsage(options: { force?: boolean; now?: number; apiKey?: string } = {}): Promise<OfficialUsageResult> {
  const now = options.now ?? Date.now()
  try {
    if (!options.force) {
      const cached = (await chrome.storage.local.get(OFFICIAL_USAGE_CACHE_KEY))[OFFICIAL_USAGE_CACHE_KEY] as
        | { fetchedAt?: number; data?: OfficialUsageData }
        | undefined
      if (cached?.data && cached.fetchedAt && now - cached.fetchedAt < CACHE_TTL) {
        return { ok: true, data: cached.data, fetchedAt: cached.fetchedAt }
      }
    }
    const apiKey = options.apiKey || ((await chrome.storage.local.get('aiSettings')).aiSettings?.apiKey as string | undefined) || ''
    if (!apiKey?.trim()) return { ok: false, error: '尚未填写 API Key' }
    const base = AI_BASE_URL.replace(/\/+$/, '')
    const response = await fetch(`${base}/ugaeo/usage`, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
    })
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: response.status === 404 ? '官方用量接口暂未启用，显示本机统计' : `官方用量接口返回 HTTP ${response.status}`,
      }
    }
    const data = (await response.json()) as OfficialUsageData
    await chrome.storage.local.set({ [OFFICIAL_USAGE_CACHE_KEY]: { fetchedAt: now, data } })
    return { ok: true, data, fetchedAt: now }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}
