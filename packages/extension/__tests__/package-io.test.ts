import 'fake-indexeddb/auto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { PackageError, type BrandProfile, type ContentProject, type KnowledgeDoc, type MetricSnapshotRecord, type PlaybookItem, type PublishJob } from '@ugaeo/core'
import { deleteDbForTests, dbGetAll, dbPut } from '../src/lib/db/db'
import { exportPackageFile, packageFilename, collectExportSections } from '../src/lib/package/io'
import { applyImport, listBackups, loadPackagePreview, undoImport } from '../src/lib/package/apply'
import { listKnowledgeDocs } from '../src/lib/db/knowledge'

afterAll(async () => {
  await deleteDbForTests()
})

beforeEach(async () => {
  await deleteDbForTests()
})

function seedPlaybook(): PlaybookItem {
  return { id: 'pb1', kind: 'expression', text: '疑问式标题更有效', status: 'active', version: 1, evidence: { uses: 1, wins: 2, score: 3, sampleSize: 4 }, createdAt: 1000, updatedAt: 2000 }
}

function seedProject(id = 'p1', title = '文章一', updatedAt = 2000): ContentProject {
  return { id, schemaVersion: 1, type: 'article', version: 1, title, tags: [], master: { markdown: '正文内容' }, knowledgeRefs: [], status: 'published', variants: {}, createdAt: 1000, updatedAt }
}

function seedDoc(id = 'brand:doc1'): KnowledgeDoc {
  return { id, namespace: 'brand', kind: 'product', title: '产品手册', sourceType: 'paste', contentHash: 'hash-' + id, status: 'ready', tags: [], meta: {}, rawText: '# 产品介绍\n\n鱼骨 AEO 支持一键发布到多个平台。\n\n## 价格\n\n基础版每月 999 元。', createdAt: 1000, updatedAt: 2000 }
}

const brand: BrandProfile = { brandName: '鱼骨科技', oneLiner: 'AI 内容获客', audience: [], offerings: [], differentiators: [], proofs: [], faq: [], cta: '', tabooClaims: [], updatedAt: 2000 }
const job: PublishJob = { id: 'job-1', projectId: 'p1', syncId: 's1', kind: 'publish', platforms: ['zhihu'], status: 'completed', results: [], startedAt: 1000, finishedAt: 2000 }
const snap: MetricSnapshotRecord = { id: 'snap-1', projectId: 'p1', platform: 'zhihu', at: 1500, source: 'api', views: 100 }

async function seedAll() {
  await dbPut('playbookItems', seedPlaybook())
  await dbPut('policyVersions', { id: 'pol1', scope: 'global', status: 'active', rules: ['规则 A'], source: 'manual', evidence: { sampleSize: 10, baselineScore: 1, candidateScore: 2 }, createdAt: 1000 })
  await dbPut('knowledgeDocs', seedDoc())
  await dbPut('knowledgeDocs', { ...seedDoc('gen:p1'), namespace: 'generated', kind: 'article', projectId: 'p1' })
  await dbPut('brandProfiles', { ...brand, id: 'main' })
  await dbPut('platformPresets', { id: 'builtin:article', name: '长文主力', platformIds: ['zhihu'], contentTypes: ['article'], builtin: true, order: 0 })
  await dbPut('platformPrefs', { id: 'main', hiddenPlatformIds: ['juejin'], recommendedPresetId: 'builtin:article' })
  await dbPut('projects', seedProject())
  await dbPut('publishJobs', job)
  await dbPut('metricSnapshots', snap)
  await dbPut('leads', { id: 'lead1', projectId: 'p1', platform: 'zhihu', channel: 'comment', stage: 'qualified', attribution: { method: 'exact', confidence: 'high' }, createdAt: 3000, updatedAt: 3000 })
  await dbPut('reviews', { id: 'rev1', createdAt: 4000, periodEnd: 4000, contentIds: ['p1'], kpi: { qualified: 1 }, aiSummary: 'ok', findings: [], actions: [] })
  // 不应被导出的敏感设置
  await chrome.storage.local.set({ aiSettings: { apiKey: 'sk-secret' } })
}

describe('导出 .ugaeo', () => {
  it('只收集勾选范围，generated 文档不进入 knowledge，敏感键不进包', async () => {
    await seedAll()
    const sections = await collectExportSections({ includeKnowledge: true, includePresets: true, includeProjects: true, includeLeads: true })
    expect(sections.knowledge?.docs?.map(d => d.id)).toEqual(['brand:doc1'])
    expect(sections.knowledge?.brandProfile?.brandName).toBe('鱼骨科技')
    expect(sections.projects?.projects).toHaveLength(1)
    expect(sections.projects?.jobs).toHaveLength(1)
    expect(sections.leads?.leads).toHaveLength(1)
    expect(JSON.stringify(sections)).not.toContain('sk-secret')

    const partial = await collectExportSections({ includeKnowledge: false, includePresets: false, includeProjects: false, includeLeads: false })
    expect(partial.knowledge).toBeUndefined()
    expect(partial.projects).toBeUndefined()
    expect(partial.playbook?.items).toHaveLength(1)
  })

  it('导出文件名按时间生成', () => {
    const filename = packageFilename(new Date(2026, 11, 31, 9, 5).getTime())
    expect(filename).toBe('ugaeo-backup-20261231-0905.ugaeo')
  })
})

describe('导入应用、冲突与撤销', () => {
  it('导出 → 清库 → 预览 → 合并导入恢复数据并重建知识切片 → 撤销', async () => {
    await seedAll()
    const exported = await exportPackageFile({ includeKnowledge: true, includePresets: true, includeProjects: true, includeLeads: true }, { now: 5000, version: '2.12.0' })

    await deleteDbForTests()
    const preview = await loadPackagePreview(exported.bytes)
    expect(preview.counts.playbookItems.added).toBe(1)
    expect(preview.counts.knowledgeDocs.added).toBe(1)
    expect(preview.counts.brandProfile).toBe('add')
    expect(preview.counts.projects.added).toBe(1)
    expect(preview.counts.leads.added).toBe(2) // lead + review

    const applied = await applyImport(preview, { mode: 'merge', now: 6000 })
    expect(applied.counts.knowledgeDocs.added).toBe(1)
    expect(await dbGetAll<PlaybookItem>('playbookItems')).toHaveLength(1)
    expect(await dbGetAll<ContentProject>('projects')).toHaveLength(1)
    expect(await dbGetAll<PublishJob>('publishJobs')).toHaveLength(1)
    const docs = await listKnowledgeDocs()
    expect(docs.map(d => d.id)).toContain('brand:doc1')
    const chunks = await dbGetAll<{ docId: string }>('knowledgeChunks')
    expect(chunks.filter(c => c.docId === 'brand:doc1').length).toBeGreaterThan(0)
    expect((await dbGetAll<{ brandName: string }>('brandProfiles'))[0].brandName).toBe('鱼骨科技')

    // 撤销：恢复到导入前（空库）
    expect(await listBackups()).toHaveLength(1)
    expect(await undoImport(applied.backupId)).toBe(true)
    expect(await dbGetAll('projects')).toHaveLength(0)
    expect(await dbGetAll('knowledgeDocs')).toHaveLength(0)
    expect(await dbGetAll('playbookItems')).toHaveLength(0)
  })

  it('合并模式：同 id 项目冲突时保留本地并另存导入副本，重映射任务与指标', async () => {
    await seedAll()
    const exported = await exportPackageFile({ includeKnowledge: false, includePresets: false, includeProjects: true, includeLeads: false }, { now: 5000 })

    await deleteDbForTests()
    await dbPut('projects', seedProject('p1', '本地已修改的标题', 9000))
    await dbPut('playbookItems', seedPlaybook())
    const preview = await loadPackagePreview(exported.bytes)
    expect(preview.counts.projects.conflicts).toBe(1)
    expect(preview.conflicts[0]).toMatchObject({ kind: 'project', id: 'p1' })

    const applied = await applyImport(preview, { mode: 'merge', now: 7000 })
    const projects = await dbGetAll<ContentProject>('projects')
    expect(new Set(projects.map(p => p.title))).toEqual(new Set(['本地已修改的标题', '文章一']))
    const imported = projects.find(p => p.id.startsWith('p1-imported-'))!
    expect(imported).toBeTruthy()
    const jobs = await dbGetAll<PublishJob>('publishJobs')
    expect(jobs.find(j => j.projectId === imported.id)).toBeTruthy()
    const snaps = await dbGetAll<MetricSnapshotRecord>('metricSnapshots')
    expect(snaps.find(s => s.projectId === imported.id)).toBeTruthy()
    // 本地项目仍在 p1 下
    expect(projects.find(p => p.id === 'p1')?.title).toBe('本地已修改的标题')
    expect(applied.counts.projects.conflicts).toBe(1)
    // 经验条目已存在且同版 → 跳过
    expect(applied.counts.playbookItems.skipped).toBe(1)
  })

  it('合并模式：同 id 线索取较新版本', async () => {
    await seedAll()
    const exported = await exportPackageFile({ includeKnowledge: false, includePresets: false, includeProjects: false, includeLeads: true }, { now: 5000 })
    await deleteDbForTests()
    await dbPut('leads', { id: 'lead1', stage: 'won', amount: 5000, channel: 'comment', attribution: { method: 'manual', confidence: 'high' }, createdAt: 3000, updatedAt: 9000 })
    const preview = await loadPackagePreview(exported.bytes)
    expect(preview.counts.leads.skipped).toBe(1) // 线索本地更新 → 跳过；复盘本地没有 → 新增
    const applied = await applyImport(preview, { mode: 'merge', now: 8000 })
    expect(applied.counts.leads.added).toBe(1)
    const leads = await dbGetAll<{ id: string; stage: string }>('leads')
    expect(leads[0].stage).toBe('won')
  })

  it('覆盖模式清空对应 store 后写入；加密包需要口令', async () => {
    await seedAll()
    const exported = await exportPackageFile({ includeKnowledge: true, includePresets: true, includeProjects: false, includeLeads: false, password: 'pw-123' }, { now: 5000 })
    await deleteDbForTests()
    await dbPut('playbookItems', { ...seedPlaybook(), id: 'local-item', text: '本地独有', updatedAt: 9999 })

    await expect(loadPackagePreview(exported.bytes)).rejects.toMatchObject({ code: 'encrypted_required' })
    await expect(loadPackagePreview(exported.bytes, { password: 'wrong' })).rejects.toMatchObject({ code: 'bad_password' })
    const preview = await loadPackagePreview(exported.bytes, { password: 'pw-123' })
    await applyImport(preview, { mode: 'replace', now: 6000 })
    const items = await dbGetAll<PlaybookItem>('playbookItems')
    expect(items.map(i => i.id)).toEqual(['pb1'])
    expect(await dbGetAll('platformPresets')).toHaveLength(1)
  })
})
