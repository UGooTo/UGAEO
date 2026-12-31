import 'fake-indexeddb/auto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { HotBoard, ViralTemplate } from '@ugaeo/core'
import { DB_NAME, DB_VERSION, STORE_NAMES, dbGetAll, deleteDbForTests, openDb } from '../src/lib/db/db'
import { deleteTopicIdea, listTopicIdeas, newTopicIdea, saveTopicIdea } from '../src/lib/db/topic-ideas'
import { clearLegacyHotlistCache, getHotSnapshot, listHotSnapshots, saveHotSnapshot } from '../src/lib/db/hot-snapshots'
import { listMyTemplates, saveMyTemplate } from '../src/lib/db/viral-templates'

describe('IndexedDB v2：选题库 / 热榜缓存 / 我的模板', () => {
  beforeAll(async () => {
    await deleteDbForTests()
    // 手工造一个 v1 库：只有 projects 表，并写入一条旧数据
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' })
      }
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction('projects', 'readwrite')
        tx.objectStore('projects').put({ id: 'legacy-1', title: '旧项目' })
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error)
      }
      request.onerror = () => reject(request.error)
    })
  })

  afterAll(async () => {
    await deleteDbForTests()
  })

  it('DB_VERSION 升到 2 且新增三张表', async () => {
    expect(DB_VERSION).toBe(2)
    expect(STORE_NAMES).toEqual(expect.arrayContaining(['topicIdeas', 'hotSnapshots', 'viralTemplates']))
  })

  it('v1 → v2 升级幂等：补建新表且旧数据保留', async () => {
    const db = await openDb()
    expect(db.version).toBe(2)
    for (const name of ['topicIdeas', 'hotSnapshots', 'viralTemplates']) {
      expect(db.objectStoreNames.contains(name)).toBe(true)
    }
    const projects = await dbGetAll<{ id: string; title: string }>('projects')
    expect(projects.find(p => p.id === 'legacy-1')?.title).toBe('旧项目')
    // 再调一次仍可用（升级分支幂等）
    const again = await openDb()
    expect(again.version).toBe(2)
  })

  it('选题库 CRUD 与工厂默认值', async () => {
    const idea = newTopicIdea({ title: '  AI 获客的三个入口  ', source: 'manual' })
    expect(idea).toMatchObject({ title: 'AI 获客的三个入口', source: 'manual', status: 'todo' })
    expect(idea.id).toMatch(/^topic-/)

    const second = newTopicIdea({ title: '第二条选题', source: 'hot', platform: 'weibo', angle: '蹭热点' })
    await saveTopicIdea(idea)
    await saveTopicIdea(second)
    const list = await listTopicIdeas()
    expect(list).toHaveLength(2)
    expect(list.map(item => item.title)).toEqual(expect.arrayContaining(['AI 获客的三个入口', '第二条选题']))

    await saveTopicIdea({ ...idea, status: 'done', updatedAt: Date.now() + 1000 })
    const updated = (await listTopicIdeas()).find(item => item.id === idea.id)
    expect(updated?.status).toBe('done')

    await deleteTopicIdea(second.id)
    expect(await listTopicIdeas()).toHaveLength(1)
  })

  it('热榜快照：存 / 取 / 列表，且清掉旧 storage 缓存键', async () => {
    const board: HotBoard = {
      platform: 'bilibili',
      name: 'B站',
      items: [{ rank: 1, title: 'B站热搜第一', heat: '50万' }],
      fetchedAt: 123,
      source: 'direct',
    }
    await saveHotSnapshot(board)
    const got = await getHotSnapshot('bilibili')
    expect(got).toMatchObject({ platform: 'bilibili', items: [{ rank: 1, title: 'B站热搜第一' }], source: 'direct' })
    expect((got as unknown as { id?: string })?.id).toBeUndefined()
    expect((await listHotSnapshots()).map(item => item.platform)).toContain('bilibili')

    const storage = (globalThis as unknown as { chrome: { storage: { local: { set: (v: Record<string, unknown>) => Promise<void>; get: (k: string) => Promise<Record<string, unknown>> } } } }).chrome.storage.local
    await storage.set({ 'hotlistCache:weibo': { items: [] }, keepMe: 1 })
    await clearLegacyHotlistCache()
    const after = await storage.get('hotlistCache:weibo')
    expect(after['hotlistCache:weibo']).toBeUndefined()
    const kept = await storage.get('keepMe')
    expect(kept.keepMe).toBe(1)
  })

  it('我的模板 CRUD', async () => {
    const now = Date.now()
    const tpl: ViralTemplate = {
      id: 'mine-1',
      kind: 'structure',
      name: '三段式清单',
      formula: '痛点 → 3 个要点 → CTA',
      platforms: [],
      source: 'mine',
      createdAt: now,
      updatedAt: now,
    }
    await saveMyTemplate(tpl)
    const list = await listMyTemplates()
    expect(list).toHaveLength(1)
    expect(list[0].name).toBe('三段式清单')
  })
})
