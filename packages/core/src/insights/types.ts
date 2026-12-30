/**
 * 效果追踪 / 询盘归因的数据模型
 *
 * 一条链路：文章 --publish--> 多个平台的目标（PublishTarget）
 *                        --> 每个平台一份指标快照（MetricsSnapshot）
 * 询盘（Inquiry）挂在 contentId 或归因码上，用于反推「哪个平台带来了生意」。
 *
 * 口径说明：各平台的「阅读」含义不同（阅读 / 曝光 / UV / 播放），
 * 所以快照里原样保留平台值，另由 `interactionOf` 提供一个可横向相加的「互动数」。
 */

/** 发布链接的类型：区分「真文章页」与「编辑器 / 草稿」，后者不能算效果 */
export type UrlKind = 'published' | 'draft' | 'editor'

/** 指标来源：api = 平台接口；page = 打开作者页读 DOM；manual = 人工填 */
export type MetricsSource = 'api' | 'page' | 'manual'

export type InquiryChannel = 'comment' | 'dm' | 'form' | 'phone' | 'wechat' | 'other'
export type InquiryStage = 'new' | 'contacted' | 'won' | 'lost'

export interface PublishTarget {
  contentId: string
  /** 产生这条目标的那次同步（历史记录 id） */
  syncId?: string
  platform: string
  postId?: string
  postUrl: string
  urlKind: UrlKind
  publishedAt: number
  /** 该平台本次使用的归因码（短链后 6 位） */
  code?: string
}

export interface MetricsSnapshot {
  at: number
  views?: number
  likes?: number
  comments?: number
  collects?: number
  shares?: number
  source: MetricsSource
  note?: string
}

/** 一篇内容（一次分发）的效果档案 */
export interface ContentRecord {
  contentId: string
  title: string
  /** 选题标签，复盘时按它分组 */
  topic?: string
  createdAt: number
  targets: PublishTarget[]
  /** 每个平台的最新快照 */
  latest: Record<string, MetricsSnapshot>
  /** 每个平台最近若干次快照，用来画增长曲线 */
  trend: Record<string, MetricsSnapshot[]>
  /** 预览用的示例数据（可一键清空，不参与真实统计标记） */
  demo?: boolean
}

export interface Inquiry {
  id: string
  contentId?: string
  platform?: string
  channel: InquiryChannel
  text?: string
  /** 用户/客服填的口头归因码 */
  code?: string
  at: number
  stage: InquiryStage
  /** 成交金额，可选 */
  amount?: number
}

/** 复盘结论（AI 生成或人工写） */
export interface ReviewRound {
  id: string
  createdAt: number
  /** 参与本轮统计的内容 */
  contentIds: string[]
  kpi: {
    contents: number
    targets: number
    views: number
    interactions: number
    inquiries: number
    won: number
  }
  /** AI 输出的 Markdown 复盘 */
  summary: string
  /** 下一轮建议：选题与平台配比 */
  nextActions?: string[]
}

/** 快照的可横向相加部分 */
export function interactionOf(s: MetricsSnapshot | undefined): number {
  if (!s) return 0
  return (s.likes || 0) + (s.comments || 0) + (s.collects || 0) + (s.shares || 0)
}

export function isEffectiveTarget(t: PublishTarget): boolean {
  return t.urlKind === 'published'
}


// ---------------------------------------------------------------------------
// v4：统一内容项目链路（PublishJob / 指标快照 / 线索 / 复盘）
// 字段定义见 docs/产品迭代开发方案-v4-终极执行版.md §3.3
// ---------------------------------------------------------------------------

import type { SyncResult } from '../types'

export type AttributionMethod = 'exact' | 'inferred' | 'manual' | 'unknown'
export type AttributionConfidence = 'high' | 'medium' | 'low'
export type LeadStage = 'new' | 'contacted' | 'qualified' | 'lost' | 'won'

export interface PublishJob {
  id: string
  projectId: string
  syncId: string
  kind: 'draft' | 'publish' | 'publishDraft'
  platforms: string[]
  results: SyncResult[]
  status: 'queued' | 'running' | 'completed' | 'failed'
  scheduledAt?: number
  startedAt?: number
  finishedAt?: number
}

/** IndexedDB metricSnapshots 表的行；at 指这一条快照的采集时间 */
export interface MetricSnapshotRecord extends MetricsSnapshot {
  id: string
  projectId: string
  platform: string
}

/** 归因短链点击 / 扫码（P1 可选回传） */
export interface TouchRecord {
  id: string
  projectId: string
  platform?: string
  code: string
  url?: string
  at: number
  source?: string
}

export interface LeadContact {
  name?: string
  phone?: string
  wechat?: string
  email?: string
}

export interface Lead {
  id: string
  projectId?: string
  platform?: string
  channel: InquiryChannel
  text?: string
  contact?: LeadContact
  intent?: string
  product?: string
  amount?: number
  stage: LeadStage
  code?: string
  attribution: { method: AttributionMethod; confidence: AttributionConfidence; reason?: string }
  dedupeHash?: string
  createdAt: number
  updatedAt: number
}

export interface ReviewAction {
  id: string
  type: 'create_next' | 'adjust_presets' | 'experiment_title' | 'add_knowledge' | 'fix_platform' | 'text'
  title: string
  reason: string
  projectId?: string
  platform?: string
  payload?: Record<string, unknown>
  done?: boolean
}

export interface Review {
  id: string
  createdAt: number
  periodStart?: number
  periodEnd: number
  contentIds: string[]
  kpi: Record<string, number>
  digestHash?: string
  digest?: unknown
  aiSummary: string
  findings: string[]
  actions: ReviewAction[]
}
