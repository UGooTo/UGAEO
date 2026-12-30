/**
 * RSI 策略晋级门槛（纯函数）
 *
 * 规则来自方案 §7.5：
 * - 样本量：有效发布 ≥ 10 篇 或 有效询盘 ≥ 5 条（二选一）；
 * - 候选分数比当前 active 高 ≥ 15%；
 * - 护栏指标不退化。
 * 不满足就保持 candidate，绝不自动注入生成提示词。
 */
import type { PlaybookItem, PolicyVersion } from './types'

export interface PromotionThresholds {
  minPublished?: number
  minQualifiedLeads?: number
  minLift?: number
}

export const DEFAULT_PROMOTION_THRESHOLDS: Required<PromotionThresholds> = {
  minPublished: 10,
  minQualifiedLeads: 5,
  minLift: 0.15,
}

export interface PolicyCandidateInput {
  score: number
  publishedCount?: number
  qualifiedLeads?: number
  guardrailsOk?: boolean
}

export interface PromotionDecision {
  promote: boolean
  lift: number | null
  reasons: string[]
}

export function decidePromotion(input: {
  candidate: PolicyCandidateInput
  active?: { score: number } | null
  thresholds?: PromotionThresholds
}): PromotionDecision {
  const thresholds = { ...DEFAULT_PROMOTION_THRESHOLDS, ...(input.thresholds || {}) }
  const reasons: string[] = []
  const published = input.candidate.publishedCount || 0
  const qualified = input.candidate.qualifiedLeads || 0
  const sampleOk = published >= thresholds.minPublished || qualified >= thresholds.minQualifiedLeads
  if (!sampleOk) {
    reasons.push(`样本不足：需有效发布 ≥ ${thresholds.minPublished} 篇或有效询盘 ≥ ${thresholds.minQualifiedLeads} 条`)
  }
  if (input.candidate.guardrailsOk === false) {
    reasons.push('护栏指标不达标（发布成功率或单询盘成本退化）')
  }
  const hasActive = !!input.active && input.active.score > 0
  let lift: number | null = null
  if (hasActive) {
    lift = (input.candidate.score - input.active!.score) / input.active!.score
    if (lift < thresholds.minLift) {
      reasons.push(`候选分数仅比当前策略高 ${(lift * 100).toFixed(1)}%，未达到 ${(thresholds.minLift * 100).toFixed(0)}% 门槛`)
    }
  } else {
    if (!(input.candidate.score > 0)) {
      reasons.push('候选策略分数为 0，不足以晋级')
    } else {
      lift = 1
    }
  }
  const promote = reasons.length === 0
  if (promote) reasons.push('满足样本量、提升幅度与护栏要求，可晋级')
  return { promote, lift, reasons }
}

/** 把已启用的经验条目压成策略规则：每条 ≤120 字、总长 ≤600 字 */
export function buildPolicyRulesFromItems(items: Array<Pick<PlaybookItem, 'text'>>, maxChars = 600): string[] {
  const rules: string[] = []
  let total = 0
  for (const item of items) {
    const text = (item.text || '').replace(/\s+/g, ' ').trim().slice(0, 120)
    if (!text) continue
    if (total + text.length > maxChars) break
    rules.push(text)
    total += text.length
  }
  return rules
}

/** 合并 active 策略规则（global + platform 匹配），总长截到 600 字 */
export function mergeActivePolicyRules(policies: PolicyVersion[], platform?: string, maxChars = 600): string[] {
  const active = policies.filter(p => p.status === 'active')
  const relevant = active.filter(
    p => p.scope === 'global' || (p.scope === 'platform' && (!p.target || !platform || p.target === platform)) || p.scope === 'task'
  )
  const out: string[] = []
  let total = 0
  for (const policy of relevant) {
    for (const rule of policy.rules || []) {
      const text = (rule || '').replace(/\s+/g, ' ').trim().slice(0, 120)
      if (!text) continue
      if (total + text.length > maxChars) return out
      out.push(text)
      total += text.length
    }
  }
  return out
}
