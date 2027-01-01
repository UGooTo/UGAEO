/**
 * 先看大纲（v5.2 编辑 v1）：提示词、解析与边界
 */
import { describe, expect, it } from 'vitest'
import { articleOutlinePrompt, parseArticleOutline } from '../outline'

describe('articleOutlinePrompt', () => {
  it('带选题、标题、模板、平台、热点与 JSON 输出要求', () => {
    const prompt = articleOutlinePrompt({
      topic: '小团队怎么做内容复盘',
      title: '小团队内容复盘：一张表就够',
      template: { name: '清单体', kind: 'structure', formula: '痛点 → 3 个要点 → 行动引导', example: '先给结论' },
      platform: 'zhihu',
      hotContext: { platform: 'zhihu', rank: 3, title: '如何做内容复盘', fetchedAt: 1 },
    })
    expect(prompt).toContain('【选题】小团队怎么做内容复盘')
    expect(prompt).toContain('【标题】小团队内容复盘：一张表就够')
    expect(prompt).toContain('【写作模板】清单体')
    expect(prompt).toContain('【目标平台】知乎')
    expect(prompt).toContain('【热点背景】如何做内容复盘（热榜第 3 位）')
    expect(prompt).toContain('3~6 个小节')
    expect(prompt).toContain('{"sections":[{"heading":"小节标题","points":["要点一","要点二"]}],"cta":"结尾行动引导"}')
    expect(prompt).toContain('只输出 JSON')
  })

  it('只传选题时不出现模板 / 平台 / 热点区块', () => {
    const prompt = articleOutlinePrompt({ topic: '选题 A' })
    expect(prompt).toContain('【选题】选题 A')
    expect(prompt).not.toContain('【写作模板】')
    expect(prompt).not.toContain('【目标平台】')
    expect(prompt).not.toContain('【热点背景】')
    expect(prompt).not.toContain('【标题】')
  })
})

describe('parseArticleOutline', () => {
  it('解析小节与要点，过滤空 heading / 空要点，最多 4 条要点', () => {
    const raw = JSON.stringify({
      sections: [
        { heading: '为什么复盘没用', points: ['痛点', '例子', '数据', '第四点', '第五点'] },
        { heading: '', points: ['没有标题的丢掉'] },
        { heading: '三个动作', points: ['建表', '每周复盘', 123, ''] },
      ],
      cta: '评论区聊聊你的复盘表',
    })
    const result = parseArticleOutline(raw)
    expect(result).not.toBeNull()
    expect(result!.sections).toHaveLength(2)
    expect(result!.sections[0].heading).toBe('为什么复盘没用')
    expect(result!.sections[0].points).toHaveLength(4)
    expect(result!.sections[1]).toEqual({ heading: '三个动作', points: ['建表', '每周复盘'] })
    expect(result!.cta).toBe('评论区聊聊你的复盘表')
  })

  it('最多 8 节，缺 cta 时为空串', () => {
    const sections = Array.from({ length: 10 }, (_, i) => ({ heading: `第 ${i + 1} 节`, points: ['要点'] }))
    const result = parseArticleOutline(JSON.stringify({ sections }))
    expect(result).not.toBeNull()
    expect(result!.sections).toHaveLength(8)
    expect(result!.cta).toBe('')
  })

  it('非法 / 空结果返回 null', () => {
    expect(parseArticleOutline('不是 JSON')).toBeNull()
    expect(parseArticleOutline(JSON.stringify({ sections: [] }))).toBeNull()
    expect(parseArticleOutline(JSON.stringify({ sections: [{ heading: '', points: [] }] }))).toBeNull()
    expect(parseArticleOutline(JSON.stringify({ cta: '只有 CTA' }))).toBeNull()
  })
})
