import 'fake-indexeddb/auto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentProject, SyncResult } from '@ugaeo/core'
import { createProject } from '@ugaeo/core'
import { deleteDbForTests } from '../src/lib/db/db'
import { deriveProjectStatusAfterPublish, publishProject } from '../src/lib/content/publish-service'
import { buildArticleFromProject } from '../src/lib/content/article-builder'
import { listJobsByProject } from '../src/lib/db/jobs'
import { listTouches } from '../src/lib/db/metrics'
import { listProjects } from '../src/lib/content/project-service'

const result = (platform: string, success: boolean, extra: Partial<SyncResult> = {}): SyncResult => ({
  platform,
  success,
  timestamp: 1,
  ...extra,
})

afterAll(async () => {
  await deleteDbForTests()
})

beforeEach(async () => {
  await deleteDbForTests()
  vi.mocked(chrome.runtime.sendMessage).mockReset()
})

function articleProject(): ContentProject {
  return createProject({
    type: 'article',
    title: '鱼骨 AEO 获客指南',
    master: { markdown: '## 结论\n\n先给答案。' },
    tags: ['AEO'],
  })
}

describe('发布后的项目状态推导', () => {
  it('草稿模式有成功即 ready，不等于已发布', () => {
    expect(deriveProjectStatusAfterPublish([result('zhihu', true, { draftOnly: true })], 'draft')).toBe('ready')
    expect(deriveProjectStatusAfterPublish([result('zhihu', true, { draftOnly: false })], 'draft')).toBe('ready')
  })

  it('草稿全失败为 failed，空结果为 draft', () => {
    expect(deriveProjectStatusAfterPublish([result('zhihu', false, { error: 'x' })], 'draft')).toBe('failed')
    expect(deriveProjectStatusAfterPublish([], 'draft')).toBe('draft')
  })

  it('发布模式：全部直发成功 published、混合 partial、全部仅草稿 ready', () => {
    expect(deriveProjectStatusAfterPublish([result('zhihu', true, { draftOnly: false })], 'publish')).toBe('published')
    expect(
      deriveProjectStatusAfterPublish([result('zhihu', true, { draftOnly: false }), result('csdn', false)], 'publish')
    ).toBe('partial')
    expect(deriveProjectStatusAfterPublish([result('zhihu', true, { draftOnly: true })], 'publish')).toBe('ready')
  })
})

describe('项目转发布 Article', () => {
  it('长文带平台 variant 标题与摘要', () => {
    const project: ContentProject = {
      ...articleProject(),
      variants: {
        zhihu: { platform: 'zhihu', title: '知乎标题', summary: '摘要', tags: ['AEO'], generatedAt: 1, sourceHash: 'h' },
      },
    }
    const article = buildArticleFromProject(project)
    expect(article.title).toBe('鱼骨 AEO 获客指南')
    expect(article.platformTitles?.zhihu).toBe('知乎标题')
    expect(article.platformBriefs?.zhihu).toMatchObject({ summary: '摘要', tags: ['AEO'] })
    expect(article.contentType).toBeUndefined()
  })

  it('图文走图集字段：卡片图优先于插画，标题取 imageText.title', () => {
    const project = createProject({ type: 'imagetext', title: '项目标题' })
    project.master.imageText = {
      title: '卡片标题',
      caption: '正文文案',
      tags: ['获客'],
      style: '清爽白底',
      updatedAt: 1,
      pages: [
        { id: 'p1', heading: 'a', body: 'b', cardImage: 'data:image/png;base64,card1', image: 'img1' },
        { id: 'p2', heading: 'c', body: 'd', image: 'img2' },
        { id: 'p3', heading: 'e', body: 'f' },
      ],
    }
    const article = buildArticleFromProject(project)
    expect(article.contentType).toBe('imagetext')
    expect(article.title).toBe('卡片标题')
    expect(article.images).toEqual(['data:image/png;base64,card1', 'img2'])
    expect(article.summary).toBe('正文文案')
  })
})

describe('项目发布服务', () => {
  it('草稿发布成功：落 PublishJob、状态 ready、登记归因码', async () => {
    const project = articleProject()
    await listProjects() // 触发 db 初始化
    const { saveProject } = await import('../src/lib/content/project-service')
    await saveProject(project)

    vi.mocked(chrome.runtime.sendMessage).mockResolvedValueOnce({
      results: [result('zhihu', true, { draftOnly: true, postUrl: 'https://zhuanlan.zhihu.com/p/1' })],
    })
    const out = await publishProject({ project, platformIds: ['zhihu'], mode: 'draft', syncId: 's1' })
    expect(out.ok).toBe(true)
    expect(out.project.status).toBe('ready')
    expect(out.project.publishedAt).toBeUndefined()

    const sent = vi.mocked(chrome.runtime.sendMessage).mock.calls[0][0] as { type: string; payload: { projectId: string; platforms: string[] } }
    expect(sent.type).toBe('SYNC_ARTICLE')
    expect(sent.payload.projectId).toBe(project.id)

    const stored = await listProjects()
    expect(stored.find(p => p.id === project.id)?.status).toBe('ready')
    const jobs = await listJobsByProject(project.id)
    expect(jobs).toHaveLength(1)
    expect(jobs[0]).toMatchObject({ syncId: 's1', kind: 'draft', status: 'completed' })
    const touches = await listTouches()
    expect(touches[0]).toMatchObject({ projectId: project.id, platform: 'zhihu', source: 'draft' })
    expect(touches[0].code).toHaveLength(6)
  })

  it('发布部分成功：状态 partial，且记录 publishedAt', async () => {
    const project = articleProject()
    const { saveProject } = await import('../src/lib/content/project-service')
    await saveProject(project)
    vi.mocked(chrome.runtime.sendMessage).mockResolvedValueOnce({
      results: [
        result('zhihu', true, { draftOnly: false, postUrl: 'https://zhuanlan.zhihu.com/p/2' }),
        result('csdn', false, { error: '未登录' }),
      ],
    })
    const out = await publishProject({ project, platformIds: ['zhihu', 'csdn'], mode: 'publish', syncId: 's2' })
    expect(out.ok).toBe(true)
    expect(out.project.status).toBe('partial')
    expect(out.project.publishedAt).toBeTruthy()
    const touches = (await listTouches()).filter(t => t.projectId === project.id)
    expect(touches.map(t => t.platform)).toEqual(['zhihu'])
  })

  it('后台消息抛错时返回错误且不抛异常', async () => {
    const project = articleProject()
    vi.mocked(chrome.runtime.sendMessage).mockRejectedValueOnce(new Error('后台离线'))
    const out = await publishProject({ project, platformIds: ['zhihu'], mode: 'publish', syncId: 's3' })
    expect(out.ok).toBe(false)
    expect(out.error).toContain('后台离线')
    const jobs = await listJobsByProject(project.id)
    expect(jobs[0].status).toBe('failed')
  })

  it('图文没有卡片图时直接拒绝，不发消息', async () => {
    const project = createProject({ type: 'imagetext', title: '图文' })
    project.master.imageText = {
      title: '图文', caption: '', tags: [], style: '清爽白底', updatedAt: 1,
      pages: [{ id: 'p1', heading: 'a', body: 'b' }],
    }
    const out = await publishProject({ project, platformIds: ['xiaohongshu'], mode: 'publish' })
    expect(out.ok).toBe(false)
    expect(out.error).toContain('卡片图')
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled()
  })
})
