import { describe, expect, it } from 'vitest'
import { retrieveKnowledge, type BrandProfile, type KnowledgeChunk, type KnowledgeDoc } from '@ugaeo/core'
import { parseViralExtract, parseViralTopics, viralExtractPrompt, viralTopicsPrompt } from '@ugaeo/core'

function doc(id: string, title: string): Pick<KnowledgeDoc, 'id' | 'title' | 'namespace' | 'kind' | 'status'> {
  return { id, title, namespace: 'brand', kind: 'product', status: 'ready' }
}

function chunk(id: string, docId: string, text: string): KnowledgeChunk {
  return {
    id,
    docId,
    namespace: 'brand',
    kind: 'product',
    order: 0,
    text,
    headingPath: [],
    chars: text.length,
    hash: id,
  }
}

const brand: BrandProfile = {
  brandName: '鱼骨科技',
  oneLiner: 'AI 内容获客',
  audience: ['企业新媒体'],
  offerings: [],
  differentiators: [],
  proofs: [],
  faq: [],
  cta: '',
  tabooClaims: [],
  updatedAt: 1,
}

describe('知识引用范围（docIds 过滤）', () => {
  const sources = [
    { chunk: chunk('a:0', 'doc-a', '鱼骨API 一键发布到多个平台，支持图文与长文。'), doc: doc('doc-a', '产品 A') },
    { chunk: chunk('b:0', 'doc-b', '鱼骨API 获客案例：某 SaaS 团队用内容拿到询盘。'), doc: doc('doc-b', '获客案例 B') },
  ]

  it('不传 docIds：在全部资料里检索', () => {
    const result = retrieveKnowledge({ query: { text: '鱼骨API 获客' }, sources, brand })
    expect(result.context.blocks.length).toBeGreaterThan(1)
    expect(new Set(result.context.blocks.map(b => b.docId)).size).toBe(2)
  })

  it('传 docIds：只检索指定文档', () => {
    const result = retrieveKnowledge({ query: { text: '鱼骨API 获客', docIds: ['doc-b'] }, sources, brand })
    expect(result.context.blocks.length).toBeGreaterThan(0)
    expect(result.context.blocks.every(b => b.docId === 'doc-b')).toBe(true)
    expect(result.context.blocks[0].title).toBe('获客案例 B')
  })

  it('docIds 指向不存在的文档：没有命中块（品牌档案仍可注入）', () => {
    const result = retrieveKnowledge({ query: { text: '鱼骨API 获客', docIds: ['missing'] }, sources, brand })
    expect(result.context.blocks).toEqual([])
    expect(result.context.brand?.brandName).toBe('鱼骨科技')
  })
})

describe('AI 选题 / 模板结果解析', () => {
  it('parseViralTopics：去重、截断并容忍代码块包裹', () => {
    const raw = '```json\n{"ideas":[{"title":"选题一","angle":"从成本切入","audience":"老板","platform":"zhihu","reason":"资料缺口"},{"title":"选题一","angle":"重复"},{"title":"","angle":"x"},{"title":"选题二","angle":"清单角度"}]}\n```'
    const ideas = parseViralTopics(raw)
    expect(ideas).toEqual([
      { title: '选题一', angle: '从成本切入', audience: '老板', platform: 'zhihu', reason: '资料缺口' },
      { title: '选题二', angle: '清单角度' },
    ])
  })

  it('parseViralTopics：非法输入返回空数组', () => {
    expect(parseViralTopics('not json')).toEqual([])
    expect(parseViralTopics('{"ideas":[{"title":"缺角度"}]}')).toEqual([])
  })

  it('parseViralExtract：只接受 structure / title 且字段完整', () => {
    const templates = parseViralExtract(
      JSON.stringify({
        templates: [
          { kind: 'structure', name: '清单体', formula: '痛点 → 3 个要点 → CTA', example: '示例', description: '适合干货' },
          { kind: 'title', name: '结果前置', formula: '我用 {方法} 把 {指标} 做到 {B}' },
          { kind: 'hook', name: '非法类型', formula: 'x' },
          { kind: 'structure', name: '', formula: '缺名字' },
        ],
      })
    )
    expect(templates).toHaveLength(2)
    expect(templates[0]).toMatchObject({ kind: 'structure', name: '清单体' })
    expect(templates[1]).toMatchObject({ kind: 'title', name: '结果前置' })
  })

  it('提示词包含输入信号与 JSON 契约', () => {
    const topics = viralTopicsPrompt({
      hotTitles: ['[微博] 2027新年贺词'],
      brand: '鱼骨科技：AI 内容获客',
      gaps: ['能对接哪些平台？'],
      leadQuestions: ['价格怎么算'],
      highPerformers: ['一鱼多吃的实操'],
    })
    expect(topics).toContain('2027新年贺词')
    expect(topics).toContain('能对接哪些平台？')
    expect(topics).toContain('"ideas"')
    const extract = viralExtractPrompt({ title: '标题甲', markdown: '# 正文', views: 1200 })
    expect(extract).toContain('标题甲')
    expect(extract).toContain('"templates"')
    expect(extract).toContain('阅读 1200')
  })
})
