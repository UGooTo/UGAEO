/**
 * 内容项目（ContentProject）—— v4 唯一内容主对象
 *
 * 一篇内容从草稿、平台适配、发布、归因、复盘到下一版全部挂在同一个 id 下；
 * 版本链用 parentId / version 表示，每次迭代是独立一行（不覆盖旧版本）。
 * 发布任务、指标快照、线索、复盘各自单独存表（见方案 §3.2），不整块塞进本对象，
 * 避免每次写指标都把正文重写一遍。
 */
import type { ImageTextDraft } from '../compose/imagetext'
import type { AeoScore } from '../aeo/score'

export type ContentType = 'article' | 'imagetext'

export type ContentStatus =
  | 'draft'
  | 'ready'
  | 'queued'
  | 'publishing'
  | 'published'
  | 'partial'
  | 'failed'
  | 'reviewed'

export type ContentGoal = 'lead' | 'brand' | 'traffic' | 'trust'

/** 知识库引用记录：refId 是当次检索的编号（K1..Kn），chunkId 指向真实切片 */
export interface KnowledgeRef {
  refId: string
  chunkId: string
  docId: string
  title: string
  kind: string
  usedBy: 'injected' | 'reported'
}

/** 某个平台上的适配版本（标题 / 摘要 / 标签 / 正文） */
export interface PlatformVariant {
  platform: string
  title?: string
  summary?: string
  tags?: string[]
  markdown?: string
  imageText?: {
    title: string
    caption: string
    tags: string[]
    pageTexts: string[]
  }
  generatedAt: number
  /** 生成该版本时的主稿 hash，主稿没变就复用，避免重复调 AI */
  sourceHash: string
}

export interface ContentMaster {
  markdown?: string
  html?: string
  cover?: string
  images?: string[]
  imageText?: ImageTextDraft
}

export interface ContentProject {
  id: string
  schemaVersion: 1
  type: ContentType
  parentId?: string
  version: number
  title: string
  summary?: string
  tags: string[]
  goal?: ContentGoal
  audience?: string
  master: ContentMaster
  knowledgeRefs: KnowledgeRef[]
  aeo?: AeoScore
  status: ContentStatus
  variants: Record<string, PlatformVariant>
  experimentId?: string
  /** 迁移标记（legacyKey / legacySync 等）与扩展元数据 */
  meta?: Record<string, unknown>
  createdAt: number
  updatedAt: number
  publishedAt?: number
  archivedAt?: number
}
