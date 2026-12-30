import { describe, expect, it } from 'vitest'
import {
  PROJECT_TRANSITIONS,
  canTransition,
  createNextVersion,
  createProject,
  deriveStatusFromJob,
  projectContentHash,
} from '../index'
import type { ContentProject } from '../types'
import type { SyncResult } from '../../types'

describe('内容项目状态机', () => {
  it('草稿可以直接进入发布或排队', () => {
    expect(canTransition('draft', 'ready')).toBe(true)
    expect(canTransition('draft', 'publishing')).toBe(true)
    expect(canTransition('draft', 'queued')).toBe(true)
  })

  it('非法跃迁被拒绝（草稿不能直接视为已发布）', () => {
    expect(canTransition('draft', 'published')).toBe(false)
    expect(canTransition('published', 'failed')).toBe(false)
    expect(canTransition('reviewed', 'draft')).toBe(false)
  })

  it('相同状态视为合法（幂等更新）', () => {
    for (const status of Object.keys(PROJECT_TRANSITIONS)) {
      expect(canTransition(status as ContentProject['status'], status as ContentProject['status'])).toBe(true)
    }
  })

  it('发布结果推导状态：全成功 / 部分成功 / 全失败 / 空', () => {
    const ok: SyncResult = { platform: 'zhihu', success: true }
    const bad: SyncResult = { platform: 'weibo', success: false, error: 'x' }
    expect(deriveStatusFromJob([ok, ok])).toBe('published')
    expect(deriveStatusFromJob([ok, bad])).toBe('partial')
    expect(deriveStatusFromJob([bad])).toBe('failed')
    expect(deriveStatusFromJob([])).toBe('failed')
  })
})

describe('内容项目工厂', () => {
  it('createProject 填默认值且 master 是副本', () => {
    const input = { type: 'article' as const, title: '测试', master: { markdown: '正文', images: ['a.png'] }, tags: ['t1'] }
    const project = createProject(input, 1000)
    expect(project.id).toBeTruthy()
    expect(project.schemaVersion).toBe(1)
    expect(project.status).toBe('draft')
    expect(project.version).toBe(1)
    expect(project.createdAt).toBe(1000)
    expect(project.master.markdown).toBe('正文')
    expect(project.knowledgeRefs).toEqual([])
    expect(project.variants).toEqual({})
    input.master.images.push('b.png')
    expect(project.master.images).toEqual(['a.png'])
  })

  it('图文项目保留 imageText 结构且深拷贝页面', () => {
    const project = createProject({
      type: 'imagetext',
      title: '卡片',
      master: {
        imageText: {
          title: '卡片',
          caption: '文案',
          tags: ['话题'],
          pages: [{ id: 'p1', heading: '结论', body: '解释' }],
          style: '清爽白底',
          updatedAt: 1,
        },
      },
    })
    const page = project.master.imageText!.pages[0]
    page.heading = '改了'
    expect(project.master.imageText!.pages[0].heading).toBe('改了')
    expect(project.master.imageText!.tags).toEqual(['话题'])
  })

  it('createNextVersion 建立版本链，清空发布与平台适配状态', () => {
    const parent = createProject({ type: 'article', title: '第一版', master: { markdown: 'v1' } }, 1000)
    parent.status = 'published'
    parent.version = 2
    parent.variants = { zhihu: { platform: 'zhihu', title: '适配', generatedAt: 1, sourceHash: 'h' } }
    parent.aeo = { total: 80, dims: { answerability: 80, structure: 80, entity: 80, evidence: 80, freshness: 80 }, issues: [] }
    parent.publishedAt = 2000

    const next = createNextVersion(parent, { title: '第二版' }, 3000)
    expect(next.id).not.toBe(parent.id)
    expect(next.parentId).toBe(parent.id)
    expect(next.version).toBe(3)
    expect(next.title).toBe('第二版')
    expect(next.status).toBe('draft')
    expect(next.variants).toEqual({})
    expect(next.publishedAt).toBeUndefined()
    expect(next.aeo).toBeUndefined()
    expect(next.master.markdown).toBe('v1')
    expect(next.createdAt).toBe(3000)
    expect(next.knowledgeRefs).toEqual(parent.knowledgeRefs)
  })

  it('主稿 hash 稳定，标题或正文变化后不同', () => {
    const a = createProject({ type: 'article', title: 'A', master: { markdown: '正文' } })
    const b = createProject({ type: 'article', title: 'A', master: { markdown: '正文' } })
    const c = createProject({ type: 'article', title: 'A', master: { markdown: '正文2' } })
    expect(projectContentHash(a)).toBe(projectContentHash(b))
    expect(projectContentHash(a)).not.toBe(projectContentHash(c))
    const d = { ...a, title: 'B' }
    expect(projectContentHash(a)).not.toBe(projectContentHash(d))
  })
})
