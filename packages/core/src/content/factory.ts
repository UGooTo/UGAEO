/**
 * 内容项目工厂与 hash
 *
 * 纯函数：不读时钟以外的外部状态（可传 now 便于测试）。
 * createNextVersion 生成独立一行 v+1，清空发布/适配记录、保留知识引用与主稿，
 * 保证旧版本永远可追溯。
 */
import md5Lib from 'js-md5'
import type { ContentGoal, ContentMaster, ContentProject, ContentType } from './types'

// js-md5 导出的是函数本身（与 zhihu 适配器同样的用法）
const md5 = md5Lib as unknown as (value: string) => string

function newId(prefix: string): string {
  const anyCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (anyCrypto?.randomUUID) return anyCrypto.randomUUID()
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function cloneMaster(master: Partial<ContentMaster> | undefined): ContentMaster {
  if (!master) return {}
  const out: ContentMaster = {}
  if (typeof master.markdown === 'string') out.markdown = master.markdown
  if (typeof master.html === 'string') out.html = master.html
  if (typeof master.cover === 'string') out.cover = master.cover
  if (Array.isArray(master.images)) out.images = [...master.images]
  if (master.imageText) {
    out.imageText = {
      ...master.imageText,
      tags: [...(master.imageText.tags || [])],
      pages: (master.imageText.pages || []).map(page => ({ ...page })),
    }
  }
  return out
}

export function createProject(
  input: {
    type: ContentType
    title?: string
    master?: Partial<ContentMaster>
    goal?: ContentGoal
    audience?: string
    tags?: string[]
    parentId?: string
  },
  now = Date.now()
): ContentProject {
  return {
    id: newId('proj'),
    schemaVersion: 1,
    type: input.type,
    version: 1,
    title: input.title || '',
    summary: undefined,
    tags: input.tags ? [...input.tags] : [],
    goal: input.goal,
    audience: input.audience,
    master: cloneMaster(input.master),
    knowledgeRefs: [],
    status: 'draft',
    variants: {},
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * 基于某篇内容创建下一版（v+1）
 *
 * 不复制平台适配、发布状态与历史指标：下一版要重新走分析与发布。
 * 默认保留 parentId 连接，version 递增，标题默认沿用父版本（可在 patch 覆盖）。
 */
export function createNextVersion(
  parent: ContentProject,
  patch: Partial<ContentProject> = {},
  now = Date.now()
): ContentProject {
  const next: ContentProject = {
    id: newId('proj'),
    schemaVersion: 1,
    type: patch.type ?? parent.type,
    parentId: parent.id,
    version: (parent.version || 1) + 1,
    title: patch.title ?? parent.title,
    summary: patch.summary ?? parent.summary,
    tags: patch.tags ? [...patch.tags] : [...parent.tags],
    goal: patch.goal ?? parent.goal,
    audience: patch.audience ?? parent.audience,
    master: cloneMaster(patch.master ?? parent.master),
    knowledgeRefs: patch.knowledgeRefs ? [...patch.knowledgeRefs] : [...parent.knowledgeRefs],
    status: 'draft',
    variants: {},
    createdAt: now,
    updatedAt: now,
  }
  if (patch.experimentId) next.experimentId = patch.experimentId
  return next
}

/** 主稿内容 hash：平台适配与生成缓存判断「主稿有没有变」都靠它 */
export function projectContentHash(
  project: Pick<ContentProject, 'title' | 'master'>
): string {
  const master = project.master || {}
  const payload = JSON.stringify({
    title: project.title || '',
    markdown: master.markdown || '',
    html: master.html || '',
    cover: master.cover || '',
    imageText: master.imageText
      ? {
          title: master.imageText.title || '',
          caption: master.imageText.caption || '',
          tags: master.imageText.tags || [],
          pages: (master.imageText.pages || []).map(p => ({
            heading: p.heading,
            body: p.body,
            image: p.image ? 'img' : '',
            cardImage: (p as { cardImage?: string }).cardImage ? 'card' : '',
          })),
        }
      : null,
  })
  return md5(payload)
}
