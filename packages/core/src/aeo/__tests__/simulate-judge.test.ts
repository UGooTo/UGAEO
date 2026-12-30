import { describe, expect, it } from 'vitest'
import { aeoSimulatePrompt, parseAeoSimulate } from '../simulate'
import { aeoJudgePrompt, aeoRevisePrompt, mergeAeoJudgement, parseAeoJudge } from '../judge'
import type { AeoScore } from '../score'

describe('AI 预演回答', () => {
  it('提示词包含正文与 JSON 输出要求', () => {
    const prompt = aeoSimulatePrompt({ type: 'article', title: '鱼骨 AEO 指南', markdown: '## 结论\n\n能获客', brandName: '鱼骨科技' })
    expect(prompt).toContain('鱼骨 AEO 指南')
    expect(prompt).toContain('鱼骨科技')
    expect(prompt).toContain('answered')
  })

  it('解析合法 JSON：最多 5 问，分数夹在 0~100，缺分数按回答比例计算', () => {
    const parsed = parseAeoSimulate(
      JSON.stringify({
        queries: Array.from({ length: 7 }, (_, i) => ({ q: `问题 ${i + 1}`, answered: i < 3, quote: i < 3 ? '引用句' : '', gap: i < 3 ? '' : '缺数据' })),
        score: 120,
        suggestions: ['补 FAQ', '', '加案例'],
      })
    )
    expect(parsed?.queries).toHaveLength(5)
    expect(parsed?.score).toBe(100)
    expect(parsed?.suggestions).toEqual(['补 FAQ', '加案例'])

    const noScore = parseAeoSimulate(JSON.stringify({ queries: [{ q: 'a', answered: true }, { q: 'b', answered: false }] }))
    expect(noScore?.score).toBe(50)
  })

  it('非 JSON 或没有问题时返回 null', () => {
    expect(parseAeoSimulate('bad')).toBeNull()
    expect(parseAeoSimulate('{"queries":[]}')).toBeNull()
  })
})

describe('AI 采信评审与修订', () => {
  it('解析评审：非法维度归 answerability、非法修复归空、非法分数按维度平均', () => {
    const parsed = parseAeoJudge(
      JSON.stringify({
        dims: { answerability: 80, structure: 60, bogus: 10 },
        issues: [
          { dim: 'bogus', message: '缺结论', fix: 'do_magic' },
          { dim: 'evidence', message: '缺数字', fix: 'add_data' },
          { dim: 'structure', message: '无 FAQ', fix: 'add_faq' },
          { dim: 'freshness', message: '第四条应被丢弃' },
        ],
        summary: '还行',
      })
    )
    expect(parsed?.total).toBe(70)
    expect(parsed?.issues).toHaveLength(3)
    expect(parsed?.issues[0]).toMatchObject({ dim: 'answerability', message: '缺结论' })
    expect(parsed?.issues[0].fix).toBeUndefined()
    expect(parsed?.issues[1].fix).toBe('add_data')
  })

  it('提示词包含规则已发现问题与维度说明；修订提示词列出问题', () => {
    const rule: AeoScore = {
      total: 50,
      dims: { answerability: 50, structure: 50, entity: 50, evidence: 50, freshness: 50 },
      issues: [{ id: 'summary', dim: 'answerability', message: '缺少结论摘要', fix: 'add_summary' }],
    }
    const prompt = aeoJudgePrompt({ type: 'article', title: 't', body: '正文', ruleScore: rule })
    expect(prompt).toContain('缺少结论摘要')
    expect(prompt).toContain('answerability')
    const revise = aeoRevisePrompt({ title: 't', content: '原文', issues: [{ message: '缺 FAQ' }] })
    expect(revise).toContain('缺 FAQ')
    expect(revise).toContain('原文')
  })

  it('合并评审：AI 分数覆盖维度，问题去重且最多 3 条', () => {
    const rule: AeoScore = {
      total: 55,
      dims: { answerability: 40, structure: 60, entity: 70, evidence: 50, freshness: 55 },
      issues: [
        { id: 'summary', dim: 'answerability', message: '缺少结论摘要', fix: 'add_summary' },
        { id: 'faq', dim: 'structure', message: '没有 FAQ', fix: 'add_faq' },
      ],
    }
    const merged = mergeAeoJudgement(rule, {
      total: 78,
      dims: { answerability: 85, structure: 72 },
      issues: [
        { id: 'ai-1', dim: 'evidence', message: '缺数字', fix: 'add_data' },
        { id: 'ai-2', dim: 'structure', message: '没有 FAQ', fix: 'add_faq' },
        { id: 'ai-3', dim: 'freshness', message: '缺更新时间' },
      ],
    })
    expect(merged.total).toBe(78)
    expect(merged.dims.answerability).toBe(85)
    expect(merged.dims.entity).toBe(70)
    expect(merged.issues).toHaveLength(3)
    expect(merged.issues.map(i => i.message)).toEqual(['缺数字', '没有 FAQ', '缺更新时间'])
    expect(mergeAeoJudgement(rule, null)).toBe(rule)
  })
})
