import { describe, expect, it } from 'vitest'
import { checkGuardrails, rewardScore } from '../reward'
import {
  buildPolicyRulesFromItems,
  decidePromotion,
  mergeActivePolicyRules,
} from '../policy'
import type { PolicyVersion } from '../types'

describe('RSI 奖励函数', () => {
  it('按有效询盘与成交为核心加权，发布失败扣分', () => {
    expect(
      rewardScore({ qualifiedLeads: 2, wonDeals: 1, inquiries: 5, interactions: 20, publishSuccess: 4, publishFailures: 1 })
    ).toBe(20 + 30 + 15 + 4 + 4 - 2)
    expect(rewardScore({ qualifiedLeads: 0, wonDeals: 0, inquiries: 0, interactions: 0, publishSuccess: 0, publishFailures: 0 })).toBe(0)
  })

  it('护栏：发布成功率 <80% 或单询盘成本超基线 1.5 倍视为不达标', () => {
    expect(checkGuardrails({ publishSuccessRate: 0.8 }).ok).toBe(true)
    expect(checkGuardrails({ publishSuccessRate: 0.79 }).failures[0]).toContain('80%')
    expect(checkGuardrails({ publishSuccessRate: 1, costPerQualifiedLead: 16, baselineCostPerQualifiedLead: 10 }).ok).toBe(false)
    expect(checkGuardrails({ publishSuccessRate: 1, costPerQualifiedLead: 15, baselineCostPerQualifiedLead: 10 }).ok).toBe(true)
    expect(checkGuardrails({ publishSuccessRate: 1, costPerQualifiedLead: 25, baselineCostPerQualifiedLead: null }).ok).toBe(true)
  })
})

describe('策略晋级门槛', () => {
  it('样本不足、提升不足或护栏不达标都保持候选', () => {
    const noSample = decidePromotion({ candidate: { score: 100, publishedCount: 3, qualifiedLeads: 1 }, active: { score: 50 } })
    expect(noSample.promote).toBe(false)
    expect(noSample.reasons.join()).toContain('样本不足')

    const lowLift = decidePromotion({ candidate: { score: 110, publishedCount: 10 }, active: { score: 100 } })
    expect(lowLift.promote).toBe(false)
    expect(lowLift.lift).toBeCloseTo(0.1)
    expect(lowLift.reasons.join()).toContain('15%')

    const guard = decidePromotion({ candidate: { score: 200, publishedCount: 12, guardrailsOk: false }, active: { score: 100 } })
    expect(guard.promote).toBe(false)
    expect(guard.reasons.join()).toContain('护栏')
  })

  it('满足样本 + 提升 ≥15% + 护栏即晋级；询盘 ≥5 也算样本达标', () => {
    const ok = decidePromotion({ candidate: { score: 120, publishedCount: 10 }, active: { score: 100 } })
    expect(ok.promote).toBe(true)
    expect(ok.lift).toBeCloseTo(0.2)
    const byLeads = decidePromotion({ candidate: { score: 100, publishedCount: 0, qualifiedLeads: 5 } })
    expect(byLeads.promote).toBe(true)
  })

  it('没有 active 版本时候选分数为正即可晋级，0 分不晋级', () => {
    expect(decidePromotion({ candidate: { score: 42, publishedCount: 10 }, active: null }).promote).toBe(true)
    expect(decidePromotion({ candidate: { score: 0, publishedCount: 10 }, active: null }).promote).toBe(false)
  })
})

describe('策略规则拼装与注入', () => {
  it('每条 ≤120 字、总长 ≤600 字', () => {
    const items = [
      { text: 'A'.repeat(200) },
      { text: '短规则' },
      { text: '' },
      { text: 'B'.repeat(200) },
      { text: 'C'.repeat(200) },
    ]
    const rules = buildPolicyRulesFromItems(items, 600)
    expect(rules[0]).toHaveLength(120)
    expect(rules.every(rule => rule.length <= 120)).toBe(true)
    expect(rules.join('').length).toBeLessThanOrEqual(600)
  })

  it('只合并 active 且匹配全局或平台范围的规则', () => {
    const policies: PolicyVersion[] = [
      { id: 'p1', scope: 'global', status: 'active', rules: ['全局规则'], source: 'manual', evidence: { sampleSize: 1, baselineScore: 0, candidateScore: 0 }, createdAt: 1 },
      { id: 'p2', scope: 'platform', target: 'zhihu', status: 'active', rules: ['知乎规则'], source: 'review', evidence: { sampleSize: 1, baselineScore: 0, candidateScore: 0 }, createdAt: 2 },
      { id: 'p3', scope: 'platform', target: 'weixin', status: 'active', rules: ['公众号规则'], source: 'review', evidence: { sampleSize: 1, baselineScore: 0, candidateScore: 0 }, createdAt: 3 },
      { id: 'p4', scope: 'global', status: 'candidate', rules: ['候选规则'], source: 'review', evidence: { sampleSize: 1, baselineScore: 0, candidateScore: 0 }, createdAt: 4 },
    ]
    expect(mergeActivePolicyRules(policies, 'zhihu')).toEqual(['全局规则', '知乎规则'])
    expect(mergeActivePolicyRules(policies)).toEqual(['全局规则', '知乎规则', '公众号规则'])
  })
})
