/**
 * 归因链接
 *
 * 目标：让「文章 → 官网 → 询盘」这条路径上能回收来源。
 * 有后端时用短链 `${origin}/l/<code>`（302 转发 + 记点击）；
 * 后端没就绪时自动降级为带 UTM 的原文链接，不影响正文可用性。
 *
 * code 由 contentId + platform 确定性生成：同一篇在同一平台永远同一个码，
 * 客服口头问「码是多少」时不会因为重新发布而变。
 */

import type { PublishTarget } from './types'

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/** FNV-1a，纯为稳定散列，不做安全用途 */
function fnv1a(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

export function buildTrackingCode(contentId: string, platform: string): string {
  const seed = fnv1a(`${contentId}::${platform}`)
  let n = seed
  let out = ''
  for (let i = 0; i < 6; i++) {
    out += ALPHABET[n % 36]
    n = Math.floor(n / 36)
  }
  return out
}

export interface AttributionLinkInput {
  /** 服务端根地址；传空则只产出 UTM 链接 */
  origin?: string
  targetUrl: string
  code: string
  platform: string
  contentId: string
}

export interface AttributionLinkResult {
  url: string
  /** 是否走了短链（false 表示后端不可用，已降级） */
  short: boolean
  code: string
}

/**
 * 生成正文里要放的链接。
 *
 * 注意：短链是否真的可点不由这里决定，后端没上线时 `origin` 传空即可，
 * 调用方（控制台）根据返回值里的 `short` 决定是否提示「短链服务未启用」。
 */
export function buildAttributionLink(input: AttributionLinkInput): AttributionLinkResult {
  const { origin, targetUrl, code, platform, contentId } = input
  if (origin && /^https?:\/\//.test(origin)) {
    return { url: `${origin.replace(/\/+$/, '')}/l/${code}`, short: true, code }
  }
  return { url: appendUtm(targetUrl, platform, contentId), short: false, code }
}

export function appendUtm(targetUrl: string, platform: string, contentId: string): string {
  try {
    const url = new URL(targetUrl)
    url.searchParams.set('utm_source', platform)
    url.searchParams.set('utm_medium', 'content')
    url.searchParams.set('utm_campaign', contentId)
    return url.toString()
  } catch {
    // 目标地址不合法时原样返回，绝不因为加参数把正文链接弄坏
    return targetUrl
  }
}

/** 在正文末尾追加一段 CTA（已有 CTA 就不重复加） */
export function appendCallToAction(markdown: string, cta: string): string {
  if (!cta.trim()) return markdown
  if (markdown.includes(cta.trim())) return markdown
  return `${markdown.trimEnd()}\n\n---\n\n${cta.trim()}\n`
}

/** 从发布目标里挑出可用的归因码 */
export function codeOfTarget(target: PublishTarget): string {
  return target.code || buildTrackingCode(target.contentId, target.platform)
}

// ---------------------------------------------------------------------------
// v4：线索归因解析（纯函数，无 AI）
// ---------------------------------------------------------------------------

import type { AttributionConfidence, AttributionMethod } from './types'

export interface AttributionTargetRef {
  projectId: string
  platform?: string
  code?: string
  publishedAt?: number
}

export interface AttributionProjectRef {
  id: string
  title?: string
  summary?: string
  tags?: string[]
}

export interface LeadAttributionInput {
  lead: {
    code?: string
    projectId?: string
    platform?: string
    text?: string
    createdAt?: number
  }
  targets: AttributionTargetRef[]
  projects?: AttributionProjectRef[]
  /** 发布后多少天内视为可能相关，默认 14 天 */
  windowDays?: number
  /** 关键词重合阈值，默认 0.12 */
  minJaccard?: number
}

export interface LeadAttributionResult {
  projectId?: string
  platform?: string
  method: AttributionMethod
  confidence: AttributionConfidence
  reason: string
}

const STOP_WORDS = new Set([
  '的', '了', '是', '在', '我', '有', '和', '就', '不', '人', '都', '一', '一个', '这', '那', '怎么', '如何',
  '什么', '吗', '呢', '请', '问', '你们', '可以', '想', '要', '多少钱', '价格', '你好', '咨询', '了解',
])

/** 中文按 2-gram、英文数字按词切分，用于粗粒度关键词重合计分 */
export function keywordSet(text: string): Set<string> {
  const set = new Set<string>()
  const clean = (text || '').toLowerCase()
  const words = clean.match(/[a-z0-9]{2,}/g) || []
  for (const w of words) set.add(w)
  const chunks = clean.match(/[\u4e00-\u9fff]+/g) || []
  for (const chunk of chunks) {
    if (chunk.length <= 2) {
      if (!STOP_WORDS.has(chunk)) set.add(chunk)
      continue
    }
    for (let i = 0; i < chunk.length - 1; i++) {
      const gram = chunk.slice(i, i + 2)
      if (!STOP_WORDS.has(gram)) set.add(gram)
    }
  }
  return set
}

/** 两组关键词的 Jaccard 相似度（0~1） */
export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const item of a) if (b.has(item)) inter += 1
  const union = a.size + b.size - inter
  return union ? inter / union : 0
}

/**
 * 线索归属判定：精确 → 人工 → 推断（平台 + 时间窗 + 关键词）→ 未知
 *
 * 推断结果永远只给 medium，界面标注「推断」并允许人工改归属；
 * 判断不出来就老老实实 unknown，不硬塞给某篇内容。
 */
export function resolveLeadAttribution(input: LeadAttributionInput): LeadAttributionResult {
  const { lead, targets, projects = [] } = input
  const windowMs = (input.windowDays ?? 14) * 86400000
  const minJaccard = input.minJaccard ?? 0.12

  // 1. 归因码精确命中
  if (lead.code) {
    const hit = targets.find(t => (t.code || buildTrackingCode(t.projectId, t.platform || '')) === lead.code)
    if (hit) {
      return {
        projectId: hit.projectId,
        platform: hit.platform || lead.platform,
        method: 'exact',
        confidence: 'high',
        reason: `归因码 ${lead.code} 命中发布记录`,
      }
    }
  }

  // 2. 显式指定项目（人工）
  if (lead.projectId) {
    const exists = projects.some(p => p.id === lead.projectId) || targets.some(t => t.projectId === lead.projectId)
    if (exists || projects.length === 0) {
      return {
        projectId: lead.projectId,
        platform: lead.platform,
        method: 'manual',
        confidence: 'high',
        reason: '人工指定归属',
      }
    }
  }

  // 3. 平台 + 时间窗 + 关键词匹配
  const leadKeywords = keywordSet(lead.text || '')
  if (leadKeywords.size > 0) {
    let best: { projectId: string; platform?: string; score: number } | null = null
    for (const target of targets) {
      if (lead.platform && target.platform && target.platform !== lead.platform) continue
      if (target.publishedAt && typeof lead.createdAt === 'number') {
        const delta = lead.createdAt - target.publishedAt
        if (delta < 0 || delta > windowMs) continue
      }
      const project = projects.find(p => p.id === target.projectId)
      const text = [project?.title, project?.summary, ...(project?.tags || [])].filter(Boolean).join(' ')
      const score = jaccardSimilarity(leadKeywords, keywordSet(text))
      if (score >= minJaccard && (!best || score > best.score)) {
        best = { projectId: target.projectId, platform: target.platform, score }
      }
    }
    if (best) {
      return {
        projectId: best.projectId,
        platform: best.platform || lead.platform,
        method: 'inferred',
        confidence: 'medium',
        reason: `平台与时间窗内内容关键词重合度 ${(best.score * 100).toFixed(0)}%`,
      }
    }
  }

  return {
    method: 'unknown',
    confidence: 'low',
    reason: lead.code ? '归因码没有匹配到发布记录' : '缺少归因码与可匹配的信息',
  }
}
