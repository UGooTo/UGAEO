import 'fake-indexeddb/auto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { deleteDbForTests, dbGetAll } from '../src/lib/db/db'
import {
  getKnowledgeChunks,
  getBrandProfile,
  listKnowledgeDocs,
  saveBrandProfile,
} from '../src/lib/db/knowledge'
import { ingestBrandDoc, removeGeneratedProject } from '../src/lib/knowledge/ingest'
import { retrieveForQuery } from '../src/lib/knowledge/search'
import { newProject, removeProject } from '../src/lib/content/project-service'

beforeEach(async () => {
  await deleteDbForTests()
})
afterAll(async () => {
  await deleteDbForTests()
})

describe('知识库入库与检索', () => {
  it('导入品牌资料生成切片；完全相同的资料重复导入被跳过', async () => {
    const first = await ingestBrandDoc({
      title: '产品手册',
      kind: 'product',
      rawText: '# 产品功能\n\n鱼骨 AEO 支持一键发布到知乎、头条和公众号。\n\n## 价格\n\n基础版每月 999 元。',
    })
    expect(first.duplicate).toBe(false)
    expect(first.chunks).toBeGreaterThanOrEqual(2)
    const chunks = await getKnowledgeChunks(first.doc.id)
    expect(chunks.length).toBe(first.chunks)
    expect(chunks[0].docId).toBe(first.doc.id)

    const second = await ingestBrandDoc({ title: '重复', rawText: first.doc.rawText })
    expect(second.duplicate).toBe(true)
    expect(await listKnowledgeDocs()).toHaveLength(1)
  })

  it('检索命中品牌资料并返回 K 编号；保存品牌档案后一并进入上下文', async () => {
    await ingestBrandDoc({
      title: '产品手册',
      kind: 'product',
      rawText: '鱼骨 AEO 支持一键发布到知乎、头条和公众号；基础版每月 999 元。',
    })
    await ingestBrandDoc({
      title: '公司团建',
      kind: 'other',
      rawText: '团队旅游照片和聚餐记录。',
    })
    await saveBrandProfile({
      brandName: '鱼骨科技',
      oneLiner: '帮中小企业做 AI 内容获客',
      audience: ['中小企业老板'],
      offerings: [{ name: '鱼骨 AEO', desc: '创作与全网分发' }],
      differentiators: [],
      proofs: [],
      faq: [],
      cta: '预约演示',
      tabooClaims: [],
      updatedAt: 0,
    })

    const result = await retrieveForQuery({ text: '鱼骨 AEO 发布平台', type: 'article' })
    expect(result.context.blocks.length).toBeGreaterThan(0)
    expect(result.context.blocks[0].refId).toBe('K1')
    expect(result.context.blocks.some(b => b.text.includes('999'))).toBe(true)
    expect(result.context.blocks.some(b => b.title === '公司团建')).toBe(false)
    expect(result.context.brand?.brandName).toBe('鱼骨科技')
    expect((await getBrandProfile())?.offerings[0].name).toBe('鱼骨 AEO')
  })

  it('保存内容项目自动进入 generated 知识库；删除项目同步清理', async () => {
    const project = await newProject({
      type: 'article',
      title: 'AI 内容获客方法',
      master: { markdown: '# 方法\n\n先梳理品牌资料，再让 AI 生成并分发。' },
    })
    const docs = await listKnowledgeDocs()
    const gen = docs.find(d => d.id === `gen:${project.id}`)
    expect(gen).toBeTruthy()
    expect(gen!.namespace).toBe('generated')
    expect(gen!.projectId).toBe(project.id)
    expect(await getKnowledgeChunks(gen!.id)).not.toHaveLength(0)

    // 生成内容只作为 exemplar 范例，不混入事实资料块
    const result = await retrieveForQuery({ text: 'AI 内容获客方法' })
    expect(result.context.blocks.every(b => b.namespace === 'brand')).toBe(true)

    await removeProject(project.id)
    expect((await listKnowledgeDocs()).some(d => d.id === `gen:${project.id}`)).toBe(false)
    expect(await dbGetAll('knowledgeChunks').then(all => all.filter(c => c.docId === `gen:${project.id}`))).toHaveLength(0)
    await removeGeneratedProject(project.id)
  })
})
