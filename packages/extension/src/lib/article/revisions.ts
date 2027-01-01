/**
 * 文章编辑的版本与撤销（v5.2 编辑 v1）
 *
 * 存 project.meta.revisions（只存文本快照，最多 10 份，超出丢最旧）。
 * 每次 AI 操作前 push；「撤销 AI 操作」恢复上一份未撤销快照并标 undone；配图资产不随 revision 回滚。
 */
import type { ArticleRevision, ContentProject } from '@ugaeo/core'

export const MAX_ARTICLE_REVISIONS = 10

function asRevision(raw: unknown): ArticleRevision | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const snapshot = record.snapshot
  if (!snapshot || typeof snapshot !== 'object') return null
  const snap = snapshot as Record<string, unknown>
  if (typeof snap.title !== 'string' || typeof snap.markdown !== 'string') return null
  const tags = Array.isArray(snap.tags) ? snap.tags.filter((tag): tag is string => typeof tag === 'string') : []
  return {
    id: typeof record.id === 'string' ? record.id : `rev-${Number(record.at) || Date.now()}`,
    at: typeof record.at === 'number' ? record.at : 0,
    source: typeof record.source === 'string' ? record.source : 'manual',
    snapshot: {
      title: snap.title,
      markdown: snap.markdown,
      tags,
      ...(typeof snap.summary === 'string' ? { summary: snap.summary } : {}),
    },
    ...(record.undone === true ? { undone: true } : {}),
  }
}

export function readRevisions(project: Pick<ContentProject, 'meta'>): ArticleRevision[] {
  const raw = (project.meta as Record<string, unknown> | undefined)?.revisions
  if (!Array.isArray(raw)) return []
  return raw.map(asRevision).filter((item): item is ArticleRevision => item !== null)
}

function withRevisions(project: ContentProject, revisions: ArticleRevision[]): ContentProject {
  return { ...project, meta: { ...(project.meta || {}), revisions } }
}

/** 把当前文本状态压一份快照，返回带新 revision 的项目（最多 10 份，丢最旧） */
export function pushRevision(project: ContentProject, source: string, now = Date.now()): ContentProject {
  const revisions = readRevisions(project)
  const revision: ArticleRevision = {
    id: `rev-${now}-${Math.random().toString(36).slice(2, 7)}`,
    at: now,
    source,
    snapshot: {
      title: project.title || '',
      summary: project.summary || '',
      tags: [...(project.tags || [])],
      markdown: project.master.markdown || '',
    },
  }
  const next = [...revisions, revision].slice(-MAX_ARTICLE_REVISIONS)
  return withRevisions(project, next)
}

export interface UndoResult {
  project: ContentProject
  revision: ArticleRevision
}

/** 撤销最近一次未撤销的快照：恢复 title / summary / tags / markdown，并把该条标 undone；没有可撤销返回 null */
export function undoLastRevision(project: ContentProject, now = Date.now()): UndoResult | null {
  const revisions = readRevisions(project)
  for (let i = revisions.length - 1; i >= 0; i -= 1) {
    const revision = revisions[i]
    if (revision.undone) continue
    const nextRevisions = revisions.map((item, index) => (index === i ? { ...item, undone: true } : item))
    const restored: ContentProject = {
      ...project,
      title: revision.snapshot.title,
      summary: revision.snapshot.summary ?? '',
      tags: [...(revision.snapshot.tags || [])],
      master: { ...project.master, markdown: revision.snapshot.markdown },
      updatedAt: now,
      meta: { ...(project.meta || {}), revisions: nextRevisions },
    }
    return { project: restored, revision: { ...revision, undone: true } }
  }
  return null
}
