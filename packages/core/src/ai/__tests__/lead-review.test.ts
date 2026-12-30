import { describe, expect, it } from 'vitest'
import {
  leadDedupeKey,
  leadExtractPrompt,
  normalizePhone,
  parseLeadExtract,
  readAttributionCode,
} from '../lead'
import { parseWeeklyReview, weeklyReviewPrompt } from '../weekly-review'

describe('线索抽取', () => {
  it('提示词包含文本与禁止编造约束', () => {
    const prompt = leadExtractPrompt('想了解鱼骨 AEO 价格 138 0000 0000', { projectTitle: '鱼骨 AEO' })
    expect(prompt).toContain('138 0000 0000')
    expect(prompt).toContain('鱼骨 AEO')
    expect(prompt).toContain('绝不猜测')
  })

  it('解析 JSON 并清洗联系方式与字段', () => {
    const parsed = parseLeadExtract(
      JSON.stringify({
        intent: '想了解报价',
        summary: '咨询鱼骨 AEO 套餐价格',
        product: '鱼骨 AEO',
        urgency: 'urgent',
        contact: { name: '王先生', phone: '+86 138-0000-0000', wechat: '微信：wang_888', email: 'A@B.COM' },
        stage: 'won',
        code: '#AbC123',
      })
    )
    expect(parsed).not.toBeNull()
    expect(parsed?.contact).toEqual({ name: '王先生', phone: '13800000000', wechat: 'wang_888', email: 'a@b.com' })
    expect(parsed?.urgency).toBe('medium')
    expect(parsed?.stage).toBe('won')
    expect(parsed?.code).toBe('abc123')
  })

  it('空输出返回 null，非法 stage 归为 new', () => {
    expect(parseLeadExtract('无')).toBeNull()
    expect(parseLeadExtract('{}')).toBeNull()
    const parsed = parseLeadExtract(JSON.stringify({ intent: '咨询', stage: 'xxx' }))
    expect(parsed?.stage).toBe('new')
  })

  it('去重键优先手机号、其次微信与邮箱，且不含明文', () => {
    const phoneKey = leadDedupeKey({ phone: '13800000000' })
    expect(phoneKey).toMatch(/^p:/)
    expect(phoneKey).not.toContain('13800000000')
    expect(leadDedupeKey({ wechat: 'wang_888' })).toMatch(/^w:/)
    expect(leadDedupeKey({ email: 'a@b.com' })).toMatch(/^e:/)
    expect(leadDedupeKey({})).toBeUndefined()
    expect(normalizePhone('+86 138 0000 0000')).toBe('13800000000')
  })

  it('只把带 # 的 6 位码识别为归因码', () => {
    expect(readAttributionCode('看到文章来的 #ab12cd 想咨询')).toBe('ab12cd')
    expect(readAttributionCode('hello world 你好')).toBeUndefined()
  })
})

describe('周复盘解析', () => {
  it('动作类型走白名单，非法类型归为 text', () => {
    const parsed = parseWeeklyReview(
      JSON.stringify({
        summary: '本周有效询盘 3 条，来自知乎。',
        findings: ['知乎提问式标题有效', ''],
        actions: [
          { type: 'create_next', title: '出第 2 版', reason: '询盘最高', projectId: 'p1' },
          { type: 'hack_system', title: '危险动作', reason: 'x' },
          { type: 'add_knowledge', title: '补案例', reason: '' },
        ],
      })
    )
    expect(parsed?.findings).toEqual(['知乎提问式标题有效'])
    expect(parsed?.actions.map(a => a.type)).toEqual(['create_next', 'text', 'add_knowledge'])
    expect(parsed?.actions[0].projectId).toBe('p1')
  })

  it('空内容返回 null，提示词包含 digest 与白名单', () => {
    expect(parseWeeklyReview('not json')).toBeNull()
    const prompt = weeklyReviewPrompt('{"kpi":{"leads":1}}')
    expect(prompt).toContain('create_next')
    expect(prompt).toContain('{"kpi":{"leads":1}}')
  })
})
