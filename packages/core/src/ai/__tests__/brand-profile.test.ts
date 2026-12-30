import { describe, expect, it } from 'vitest'
import { brandProfilePrompt, parseBrandProfile } from '../brand-profile'

describe('品牌档案 AI 整理', () => {
  it('提示词包含资料与禁止编造约束', () => {
    const prompt = brandProfilePrompt('鱼骨科技，做企业 AI 内容获客')
    expect(prompt).toContain('鱼骨科技')
    expect(prompt).toContain('绝不编造')

  })

  it('解析合法 JSON 并丢弃空项', () => {
    const parsed = parseBrandProfile(
      JSON.stringify({
        brandName: '鱼骨科技',
        oneLiner: 'AI 内容获客',
        audience: ['老板', '', '市场负责人'],
        offerings: [{ name: '鱼骨 AEO', desc: '全网分发' }, { name: '' }, null],
        proofs: ['服务 300 家', { text: '' }],
        faq: [{ q: '怎么收费', a: '按月' }, { q: '', a: 'x' }],
        cta: '预约演示',
        tabooClaims: ['保证排名第一'],
      })
    )
    expect(parsed?.brandName).toBe('鱼骨科技')
    expect(parsed?.audience).toEqual(['老板', '市场负责人'])
    expect(parsed?.offerings).toHaveLength(1)
    expect(parsed?.proofs).toEqual([{ text: '服务 300 家' }])
    expect(parsed?.faq).toHaveLength(1)
    expect(parsed?.tabooClaims).toEqual(['保证排名第一'])
  })

  it('非 JSON 或空档案返回 null', () => {
    expect(parseBrandProfile('这不是 JSON')).toBeNull()
    expect(parseBrandProfile('{}')).toBeNull()
  })
})
