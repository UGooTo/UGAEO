/**
 * v3 → v4 数据迁移测试
 */
import 'fake-indexeddb/auto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  DATA_SCHEMA_VERSION,
  DATA_SCHEMA_VERSION_KEY,
  ensureMigrated,
} from '../src/lib/db/migrations'
import { dbGetAll, deleteDbForTests, openDb } from '../src/lib/db/db'
import { listProjects } from '../src/lib/db/projects'

beforeEach(async () => {
  await deleteDbForTests()
  await chrome.storage.local.remove(DATA_SCHEMA_VERSION_KEY)
})

afterAll(async () => {
  await deleteDbForTests()
})

describe('旧数据迁移 v3 → v4', () => {
  it('空存储也标记为 v4，且仓库结构一次建好', async () => {
    const result = await ensureMigrated()
    expect(result.migrated).toBe(true)
    expect(result.from).toBe(0)
    expect(result.to).toBe(DATA_SCHEMA_VERSION)
    const db = await openDb()
    expect(Array.from(db.objectStoreNames)).toContain('projects')
    expect(Array.from(db.objectStoreNames)).toContain('knowledgeChunks')
    expect(Array.from(db.objectStoreNames)).toContain('usageLedger')
    expect(Array.from(db.objectStoreNames)).toContain('platformPrefs')
    const stored = await chrome.storage.local.get(DATA_SCHEMA_VERSION_KEY)
    expect(stored[DATA_SCHEMA_VERSION_KEY]).toBe(4)

    const again = await ensureMigrated()
    expect(again.migrated).toBe(false)
  })

  it('三份旧草稿 → 三个项目；重复执行不产生重复', async () => {
    await chrome.storage.local.set({
      pendingArticle: { title: '网页稿', content: '正文', summary: '摘要', tags: ['标签'] },
      aiArticleDraft: { title: 'AI 稿', markdown: '# AI', tags: ['ai'] },
      imageTextDraft: {
        title: '卡片组',
        caption: '文案',
        tags: ['话题'],
        pages: [{ id: 'p1', heading: '结论', body: '解释' }],
        style: '清爽白底',
        updatedAt: 500,
      },
    })

    const first = await ensureMigrated()
    expect(first.migrated).toBe(true)
    expect(first.projects).toBe(3)

    const projects = await listProjects()
    expect(projects.map(p => p.id).sort()).toEqual(['legacy:ai', 'legacy:imagetext', 'legacy:web'])
    const web = projects.find(p => p.id === 'legacy:web')!
    expect(web.type).toBe('article')
    expect(web.master.markdown).toBe('正文')
    expect(web.summary).toBe('摘要')
    expect(web.meta?.legacyKey).toBe('pendingArticle')
    const image = projects.find(p => p.id === 'legacy:imagetext')!
    expect(image.type).toBe('imagetext')
    expect(image.master.imageText?.pages).toHaveLength(1)

    await chrome.storage.local.remove(DATA_SCHEMA_VERSION_KEY)
    const second = await ensureMigrated()
    expect(second.migrated).toBe(true)
    // 已有项目不覆盖、不重复
    expect(second.projects).toBe(0)
    expect((await listProjects())).toHaveLength(3)
    // 旧键保留供回退
    const legacy = await chrome.storage.local.get('pendingArticle')
    expect(legacy.pendingArticle).toBeTruthy()
  })

  it('历史 / 效果 / 询盘 / 复盘 全部并入统一项目', async () => {
    await chrome.storage.local.set({
      syncHistory: [
        {
          id: 'sync1',
          status: 'completed',
          title: '历史一',
          platforms: ['zhihu'],
          results: [{ platform: 'zhihu', success: true, draftOnly: false, postUrl: 'https://zhuanlan.zhihu.com/p/1' }],
          startTime: 1000,
          endTime: 2000,
        },
      ],
      articleSnapshots: {
        sync1: { syncId: 'sync1', title: '历史一', markdown: '# 历史一', savedAt: 1000 },
      },
      contentPerf: {
        sync1: {
          contentId: 'sync1',
          title: '历史一',
          createdAt: 1000,
          targets: [{ platform: 'zhihu', postUrl: 'https://zhuanlan.zhihu.com/p/1', code: 'abc123' }],
          latest: { zhihu: { at: 5000, views: 120, likes: 3, source: 'api' } },
          trend: { zhihu: [{ at: 3000, views: 50, source: 'manual' }, { at: 5000, views: 120, likes: 3, source: 'api' }] },
        },
        old2: {
          contentId: 'old2',
          title: '旧内容二',
          topic: '获客',
          createdAt: 4000,
          targets: [],
          latest: { weibo: { at: 6000, views: 30, source: 'manual' } },
          trend: {},
        },
      },
      inquiries: [
        { id: 'inq1', contentId: 'old2', platform: 'weibo', channel: 'comment', text: '多少钱', stage: 'new', at: 7000 },
      ],
      reviewRounds: [
        { id: 'round1', createdAt: 8000, contentIds: ['old2'], kpi: { views: 30 }, summary: '继续写', nextActions: ['多写案例'] },
      ],
    })

    const result = await ensureMigrated()
    expect(result.jobs).toBe(1)
    expect(result.snapshots).toBe(3)
    expect(result.leads).toBe(1)
    expect(result.reviews).toBe(1)

    const projects = await listProjects()
    expect(projects.some(p => p.id === 'hist-sync1')).toBe(true)
    const historyProject = projects.find(p => p.id === 'hist-sync1')!
    expect(historyProject.master.markdown).toBe('# 历史一')
    expect(historyProject.status).toBe('published')
    expect(historyProject.meta?.legacySync).toBe(true)
    const perfProject = projects.find(p => p.id === 'perf-old2')!
    expect(perfProject.title).toBe('旧内容二')
    expect(perfProject.tags).toContain('获客')
    expect(perfProject.status).toBe('published')

    const jobs = await dbGetAll<Record<string, unknown>>('publishJobs')
    expect(jobs).toHaveLength(1)
    expect(jobs[0].projectId).toBe('hist-sync1')
    expect(jobs[0].kind).toBe('publish')

    const snapshots = await dbGetAll<Record<string, unknown>>('metricSnapshots')
    expect(snapshots).toHaveLength(3)
    expect(snapshots.filter(s => s.projectId === 'hist-sync1')).toHaveLength(2)
    // 同一快照重复迁移不会重复写
    expect(new Set(snapshots.map(s => s.id)).size).toBe(3)

    const leads = await dbGetAll<Record<string, unknown>>('leads')
    expect(leads).toHaveLength(1)
    expect(leads[0].projectId).toBe('perf-old2')
    expect((leads[0].attribution as { method: string }).method).toBe('manual')

    const reviews = await dbGetAll<Record<string, unknown>>('reviews')
    expect(reviews).toHaveLength(1)
    expect((reviews[0].actions as Array<{ title: string }>)[0].title).toBe('多写案例')
  })

  it('相同标题 + 正文的网页稿与 AI 稿合并为一条', async () => {
    await chrome.storage.local.set({
      pendingArticle: { title: '同稿', content: '同样正文' },
      aiArticleDraft: { title: '同稿', content: '同样正文' },
    })
    const result = await ensureMigrated()
    expect(result.projects).toBe(1)
  })
})
