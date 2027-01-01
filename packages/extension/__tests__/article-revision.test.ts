/**
 * 文章版本与撤销（v5.2 编辑 v1）
 */
import { describe, expect, it } from 'vitest'
import type { ContentProject } from '@ugaeo/core'
import {
  MAX_ARTICLE_REVISIONS,
  pushRevision,
  readRevisions,
  undoLastRevision,
} from '../src/lib/article/revisions'

function project(extra: Partial<ContentProject> = {}): ContentProject {
  return {
    id: 'p1',
    schemaVersion: 1,
    type: 'article',
    version: 1,
    title: '原标题',
    summary: '原摘要',
    tags: ['旧标签'],
    master: { markdown: '## 一\n\n原正文', assets: [] },
    knowledgeRefs: [],
    status: 'draft',
    variants: {},
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  }
}

describe('pushRevision', () => {
  it('把当前标题 / 摘要 / 标签 / 正文压成一份快照', () => {
    const next = pushRevision(project(), 'rewrite', 1000)
    const revisions = readRevisions(next)
    expect(revisions).toHaveLength(1)
    expect(revisions[0].source).toBe('rewrite')
    expect(revisions[0].snapshot).toEqual({
      title: '原标题',
      summary: '原摘要',
      tags: ['旧标签'],
      markdown: '## 一\n\n原正文',
    })
    expect(revisions[0].undone).toBeUndefined()
    // 原项目不被修改
    expect(readRevisions(project())).toEqual([])
  })

  it(`最多保留 ${MAX_ARTICLE_REVISIONS} 份，超出丢最旧`, () => {
    let current = project()
    for (let i = 0; i < MAX_ARTICLE_REVISIONS + 3; i += 1) {
      current = { ...current, master: { ...current.master, markdown: `版本 ${i}` } }
      current = pushRevision(current, `ai-${i}`, 1000 + i)
    }
    const revisions = readRevisions(current)
    expect(revisions).toHaveLength(MAX_ARTICLE_REVISIONS)
    expect(revisions[0].snapshot.markdown).toBe('版本 3')
    expect(revisions[revisions.length - 1].snapshot.markdown).toBe(`版本 ${MAX_ARTICLE_REVISIONS + 2}`)
  })
})

describe('undoLastRevision', () => {
  it('恢复最近一份未撤销的快照并标记 undone；配图资产不回滚', () => {
    const assets = [{ id: 'a1', dataUrl: 'data:image/png;base64,x', kind: 'inline' as const, createdAt: 1 }]
    const before = project({ master: { markdown: '改前正文', assets } })
    const pushed = pushRevision(before, 'rewrite', 1000)
    const afterAi: ContentProject = {
      ...pushed,
      title: 'AI 改后的标题',
      master: { ...pushed.master, markdown: 'AI 改后的正文' },
    }
    const result = undoLastRevision(afterAi, 2000)
    expect(result).not.toBeNull()
    expect(result!.project.title).toBe('原标题')
    expect(result!.project.master.markdown).toBe('改前正文')
    expect(result!.project.master.assets).toEqual(assets)
    expect(result!.revision.undone).toBe(true)
    expect(readRevisions(result!.project)[0].undone).toBe(true)
  })

  it('连续撤销会继续回退到更早的快照；全部撤销后返回 null', () => {
    let current = project()
    current = pushRevision(current, 'first', 1000)
    current = { ...current, title: '第一次改', master: { ...current.master, markdown: '第一次改' } }
    current = pushRevision(current, 'second', 2000)
    current = { ...current, title: '第二次改', master: { ...current.master, markdown: '第二次改' } }

    const firstUndo = undoLastRevision(current, 3000)!
    expect(firstUndo.project.master.markdown).toBe('第一次改')
    const secondUndo = undoLastRevision(firstUndo.project, 4000)!
    expect(secondUndo.project.master.markdown).toBe('## 一\n\n原正文')
    expect(undoLastRevision(secondUndo.project, 5000)).toBeNull()
  })

  it('没有 revisions 时返回 null', () => {
    expect(undoLastRevision(project())).toBeNull()
  })

  it('非法 revisions 数据被忽略，不抛错', () => {
    const broken = project({
      meta: {
        revisions: [
          null,
          'oops',
          { id: 'r1', at: 1, source: 'rewrite', snapshot: { title: 'ok', markdown: 'ok', tags: [] } },
          { id: 'r2', at: 2, source: 'rewrite', snapshot: { title: 123 } },
        ],
      },
    })
    const revisions = readRevisions(broken)
    expect(revisions).toHaveLength(1)
    expect(revisions[0].id).toBe('r1')
  })
})
