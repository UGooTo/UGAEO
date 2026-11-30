/**
 * 归因短链服务的配置
 *
 * 令牌不进代码仓库：它由用户在控制台里填一次，存在本机 chrome.storage。
 * 站点地址默认指向官方 Worker，自建也可以改。
 */
import { TRACK_ORIGIN } from '@ugaeo/core'

const KEY = 'attributionSettings'

export interface AttributionSettings {
  origin: string
  token: string
  /** 文章末尾 CTA 指向的落地页（所有内容共用，靠 code 区分来源） */
  landingUrl: string
  /** 关闭后发布不再自动登记短链，正文里用普通 UTM 链接 */
  enabled: boolean
}

export const DEFAULT_ATTRIBUTION_SETTINGS: AttributionSettings = {
  origin: TRACK_ORIGIN,
  token: '',
  landingUrl: 'https://www.ugooto.cn/',
  enabled: true,
}

export async function getAttributionSettings(): Promise<AttributionSettings> {
  const raw = await chrome.storage.local.get(KEY)
  const stored = raw[KEY] as Partial<AttributionSettings> | undefined
  return {
    ...DEFAULT_ATTRIBUTION_SETTINGS,
    ...stored,
    origin: (stored?.origin || DEFAULT_ATTRIBUTION_SETTINGS.origin).replace(/\/+$/, ''),
  }
}

let queue: Promise<unknown> = Promise.resolve()

/** 串行写：设置页与发布流程可能同时改，避免互相覆盖 */
export function saveAttributionSettings(patch: Partial<AttributionSettings>): Promise<void> {
  const run = queue.then(async () => {
    const current = await getAttributionSettings()
    const next: AttributionSettings = {
      ...current,
      ...patch,
      origin: (patch.origin ?? current.origin).replace(/\/+$/, ''),
    }
    await chrome.storage.local.set({ [KEY]: next })
  })
  queue = run.catch(() => {})
  return run
}

export function isAttributionReady(settings: AttributionSettings): boolean {
  return settings.enabled && Boolean(settings.origin) && Boolean(settings.token.trim())
}
