/**
 * 从品牌原始资料整理结构化品牌档案（M2）
 * 只产出草稿供用户确认，不直接保存。
 */
import { extractJSON } from './client'
import type { BrandProfile } from '../knowledge/types'

export function brandProfilePrompt(sourceText: string): string {
  return `你是品牌策略顾问。请根据下面的企业/品牌原始资料，整理一份结构化的品牌档案。

【原始资料】
${sourceText.slice(0, 12000)}

【硬性要求】
1. 只使用资料里出现的事实，资料没写的字段留空字符串或空数组，绝不编造数据、客户名或承诺；
2. offerings 最多 6 条，proofs 最多 6 条，faq 最多 8 条，audience 最多 4 条；
3. tabooClaims 写资料中明确不能承诺或违反广告法的说法（如「保证排名第一」），没有就空数组。

【输出格式】只输出 JSON，不要解释、不要代码块：
{"brandName":"","oneLiner":"","industry":"","audience":[""],"offerings":[{"name":"","desc":"","priceRange":"","url":""}],"differentiators":[""],"proofs":[{"text":""}],"faq":[{"q":"","a":""}],"cta":"","tabooClaims":[""]}`
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function strArray(value: unknown, limit = 12): string[] {
  if (!Array.isArray(value)) return []
  return value.map(item => str(item)).filter(Boolean).slice(0, limit)
}

export function parseBrandProfile(raw: string): Partial<BrandProfile> | null {
  const json = extractJSON<Record<string, unknown>>(raw)
  if (!json) return null
  const offerings = Array.isArray(json.offerings)
    ? json.offerings
        .map(item => {
          if (!item || typeof item !== 'object') return null
          const record = item as Record<string, unknown>
          const name = str(record.name)
          if (!name) return null
          const priceRange = str(record.priceRange)
          const url = str(record.url)
          return {
            name,
            desc: str(record.desc),
            ...(priceRange ? { priceRange } : {}),
            ...(url ? { url } : {}),
          }
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .slice(0, 6)
    : []
  const proofs = Array.isArray(json.proofs)
    ? json.proofs
        .map(item => {
          if (typeof item === 'string') return str(item) ? { text: str(item) } : null
          if (!item || typeof item !== 'object') return null
          const text = str((item as Record<string, unknown>).text)
          return text ? { text } : null
        })
        .filter((item): item is { text: string } => item !== null)
        .slice(0, 6)
    : []
  const faq = Array.isArray(json.faq)
    ? json.faq
        .map(item => {
          if (!item || typeof item !== 'object') return null
          const record = item as Record<string, unknown>
          const q = str(record.q)
          const a = str(record.a)
          return q && a ? { q, a } : null
        })
        .filter((item): item is { q: string; a: string } => item !== null)
        .slice(0, 8)
    : []

  const brandName = str(json.brandName)
  const oneLiner = str(json.oneLiner)
  if (!brandName && !oneLiner && !offerings.length) return null
  return {
    brandName,
    oneLiner,
    industry: str(json.industry) || undefined,
    audience: strArray(json.audience, 4),
    offerings,
    differentiators: strArray(json.differentiators),
    proofs,
    faq,
    cta: str(json.cta),
    tabooClaims: strArray(json.tabooClaims),
    updatedAt: Date.now(),
  }
}
