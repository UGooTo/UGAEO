/**
 * 把「内容 × 平台」的归因码登记到短链服务
 *
 * 为什么在发布后登记：短链要能跳到落地页，就得先知道 code 对应哪个落地页。
 * 登记失败不影响发布 —— 正文里的链接会退回带 UTM 的普通链接，
 * 只是点击数据拿不到，不能因为一个统计服务挂掉就让用户发不出去。
 */
import { buildTrackingCode, type ContentRecord } from '@ugaeo/core'
import { getAttributionSettings, isAttributionReady, type AttributionSettings } from '../attribution-settings'
import { createLogger } from '../logger'

const logger = createLogger('Attribution')
const TIMEOUT = 6000

export interface RegisterResult {
  registered: number
  failed: number
  /** 配置不全（没令牌）时直接跳过，不算失败 */
  skipped: boolean
  /** 第一条失败原因，便于在控制台提示（如落地页不在白名单） */
  error?: string
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const text = await res.text()
    let data: unknown = null
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
    return { ok: res.ok, status: res.status, data }
  } finally {
    clearTimeout(timer)
  }
}

/** 只用一次请求确认站点与令牌是否可用（登记一个固定测试码） */
export async function pingAttribution(
  settings?: AttributionSettings,
): Promise<{ ok: boolean; error?: string }> {
  const config = settings || (await getAttributionSettings())
  if (!config.origin) return { ok: false, error: '未填写短链站点地址' }
  if (!config.token) return { ok: false, error: '未填写登记令牌' }

  try {
    const res = await postJson(
      `${config.origin}/link`,
      {
        code: 'ping01',
        url: config.landingUrl || 'https://www.ugooto.cn/',
        platform: 'ping',
        contentId: 'ping',
      },
      { 'x-ugaeo-token': config.token },
    )
    if (res.status === 401) return { ok: false, error: '令牌不正确' }
    if (!res.ok) {
      const detail = (res.data as { error?: string } | null)?.error
      return { ok: false, error: detail || `服务返回 ${res.status}` }
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, error: (error as Error).message || '连不上短链服务' }
  }
}

/** 给这批内容的每个「内容 × 平台」登记一条短链 */
export async function registerContentLinks(
  records: ContentRecord[],
  settings?: AttributionSettings,
): Promise<RegisterResult> {
  const config = settings || (await getAttributionSettings())
  if (!isAttributionReady(config)) {
    return { registered: 0, failed: 0, skipped: true }
  }

  let registered = 0
  let failed = 0
  let firstError: string | undefined

  for (const record of records) {
    for (const target of record.targets) {
      const code = target.code || buildTrackingCode(record.contentId, target.platform)
      try {
        const res = await postJson(
          `${config.origin}/link`,
          {
            code,
            url: config.landingUrl || 'https://www.ugooto.cn/',
            platform: target.platform,
            contentId: record.contentId,
          },
          { 'x-ugaeo-token': config.token },
        )
        if (res.ok) {
          registered += 1
        } else {
          failed += 1
          // 400 多半是落地页不在白名单，把服务端那句话原样带回去
          const detail = (res.data as { error?: string } | null)?.error
          firstError = firstError || detail || `服务返回 ${res.status}`
        }
      } catch (error) {
        failed += 1
        firstError = firstError || (error as Error).message
        logger.warn(`link register failed ${code}: ${(error as Error).message}`)
      }
    }
  }

  logger.info(`attribution links: ${registered} ok, ${failed} failed`)
  return { registered, failed, skipped: false, error: firstError }
}
