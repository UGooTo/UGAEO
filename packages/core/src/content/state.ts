/**
 * 内容项目状态机
 *
 * 规则集中在这里，UI 与后台都不允许自己拼状态：
 * - 发布任务结束后用 deriveStatusFromJob 决定项目落到哪个状态；
 * - 分享/重试等回流用 canTransition 校验。
 */
import type { SyncResult } from '../types'
import type { ContentStatus } from './types'

export const PROJECT_TRANSITIONS: Record<ContentStatus, ContentStatus[]> = {
  draft: ['ready', 'queued', 'publishing'],
  ready: ['queued', 'publishing', 'draft'],
  queued: ['publishing', 'failed', 'ready'],
  publishing: ['published', 'partial', 'failed'],
  partial: ['publishing', 'published', 'ready'],
  failed: ['publishing', 'ready'],
  published: ['reviewed', 'publishing'],
  reviewed: ['publishing'],
}

export function canTransition(from: ContentStatus, to: ContentStatus): boolean {
  if (from === to) return true
  return PROJECT_TRANSITIONS[from]?.includes(to) ?? false
}

/**
 * 根据一次发布任务的结果推导项目状态
 *
 * - 全部成功 → published
 * - 成功与失败混合 → partial
 * - 全部失败或空结果 → failed
 */
export function deriveStatusFromJob(results: SyncResult[]): 'published' | 'partial' | 'failed' {
  if (!results || results.length === 0) return 'failed'
  const ok = results.filter(r => r.success).length
  if (ok === results.length) return 'published'
  if (ok === 0) return 'failed'
  return 'partial'
}
