import { describe, expect, it } from 'vitest'
import { buildTrackingCode, jaccardSimilarity, keywordSet, resolveLeadAttribution } from '../attribution'

const targets = [
  { projectId: 'p1', platform: 'zhihu', code: buildTrackingCode('p1', 'zhihu'), publishedAt: 1_000_000_000 },
  { projectId: 'p2', platform: 'xiaohongshu', publishedAt: 1_000_100_000 },
]
const projects = [
  { id: 'p1', title: '鱼骨 AEO 内容获客怎么做', summary: '全网分发与询盘归因', tags: ['获客'] },
  { id: 'p2', title: '小红书图文卡片排版技巧', summary: '卡片设计与发布', tags: ['小红书'] },
]

describe('线索归因解析', () => {
  it('归因码命中为精确高置信', () => {
    const result = resolveLeadAttribution({
      lead: { code: buildTrackingCode('p1', 'zhihu') },
      targets,
      projects,
    })
    expect(result).toMatchObject({ projectId: 'p1', platform: 'zhihu', method: 'exact', confidence: 'high' })
  })

  it('显式项目归属视为人工', () => {
    const result = resolveLeadAttribution({ lead: { projectId: 'p2' }, targets, projects })
    expect(result).toMatchObject({ projectId: 'p2', method: 'manual', confidence: 'high' })
  })

  it('平台 + 时间窗 + 关键词重合判为推断', () => {
    const result = resolveLeadAttribution({
      lead: { platform: 'xiaohongshu', text: '小红书图文卡片排版怎么排？', createdAt: 1_000_200_000 },
      targets,
      projects,
    })
    expect(result).toMatchObject({ projectId: 'p2', method: 'inferred', confidence: 'medium' })
    expect(result.reason).toContain('关键词')
  })

  it('超出时间窗或平台不同不推断', () => {
    const late = resolveLeadAttribution({
      lead: { platform: 'xiaohongshu', text: '小红书图文卡片排版怎么排？', createdAt: 1_000_100_000 + 40 * 86400000 },
      targets,
      projects,
    })
    expect(late.method).toBe('unknown')
    const wrongPlatform = resolveLeadAttribution({
      lead: { platform: 'zhihu', text: '小红书图文卡片排版怎么排？', createdAt: 1_000_200_000 },
      targets,
      projects,
    })
    expect(wrongPlatform.method).toBe('unknown')
  })

  it('没有任何线索时为未知低置信', () => {
    const result = resolveLeadAttribution({ lead: { text: '你好' }, targets, projects })
    expect(result).toMatchObject({ method: 'unknown', confidence: 'low' })
    expect(result.projectId).toBeUndefined()
  })

  it('关键词集合与 Jaccard 对空值安全', () => {
    expect(jaccardSimilarity(keywordSet(''), keywordSet('abc'))).toBe(0)
    expect(jaccardSimilarity(keywordSet('鱼骨 获客'), keywordSet('鱼骨 获客'))).toBeGreaterThan(0.5)
  })
})
