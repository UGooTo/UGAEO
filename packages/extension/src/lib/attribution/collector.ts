/**
 * A 层：指标自动采集（v4，统一从 publishJobs 找已发布目标）
 *
 * 目标来自发布任务里成功且非草稿、带 postUrl 的结果；
 * 每个（项目 × 平台）只保留最新一条快照，重复采集同一天不会让数字虚高。
 */
import type { MetricSnapshotRecord, PublishJob } from '@ugaeo/core'
import { listJobs } from '../db/jobs'
import { saveSnapshot, listSnapshots } from '../db/metrics'
import { listProjects } from '../db/projects'
import { fetchPublicMetrics, hasPublicFetcher, type PublicMetrics } from './fetchers'

export interface MetricsSyncV2Result {
  updated: number
  skipped: number
  failed: Array<{ projectId: string; platform: string; reason: string }>
}

export interface CollectTarget {
  projectId: string
  platform: string
  postUrl: string
  title: string
}

/** 从发布任务里提取可采集目标（去重） */
export function collectTargets(jobs: PublishJob[], titleByProject: Map<string, string>): CollectTarget[] {
  const seen = new Set<string>()
  const targets: CollectTarget[] = []
  for (const job of jobs) {
    for (const result of job.results || []) {
      if (!result.success || result.draftOnly !== false || !result.postUrl) continue
      const key = `${job.projectId}|${result.platform}|${result.postUrl}`
      if (seen.has(key)) continue
      seen.add(key)
      targets.push({
        projectId: job.projectId,
        platform: result.platform,
        postUrl: result.postUrl,
        title: titleByProject.get(job.projectId) || '',
      })
    }
  }
  return targets
}

/** 距上次自动采集不足 20 小时则跳过（定时任务一天一次，手动刷新可传 force） */
export function shouldCollect(snapshots: MetricSnapshotRecord[], projectId: string, platform: string, now: number, force: boolean): boolean {
  if (force) return true
  const recent = snapshots
    .filter(s => s.projectId === projectId && s.platform === platform && s.source === 'api')
    .reduce((max, s) => Math.max(max, s.at), 0)
  return now - recent >= 20 * 3600 * 1000
}

export async function syncAllMetricsV2(options: { force?: boolean; now?: number } = {}): Promise<MetricsSyncV2Result> {
  const now = options.now ?? Date.now()
  const result: MetricsSyncV2Result = { updated: 0, skipped: 0, failed: [] }
  const jobs = await listJobs()
  const snapshots = await listSnapshots()
  const projects = await listProjects()
  const titleByProject = new Map(projects.map(p => [p.id, p.title || '']))
  const targets = collectTargets(jobs, titleByProject)

  for (const target of targets) {
    if (!hasPublicFetcher(target.platform)) {
      result.skipped += 1
      continue
    }
    if (!shouldCollect(snapshots, target.projectId, target.platform, now, options.force === true)) {
      result.skipped += 1
      continue
    }
    try {
      const data: PublicMetrics | null = await fetchPublicMetrics(target.platform, target.postUrl)
      if (!data || data.views === undefined) {
        result.skipped += 1
        continue
      }
      await saveSnapshot({
        id: `snap-${target.projectId}-${target.platform}-${now}`,
        projectId: target.projectId,
        platform: target.platform,
        at: now,
        source: 'api',
        ...data,
      })
      snapshots.push({
        id: `snap-${target.projectId}-${target.platform}-${now}`,
        projectId: target.projectId,
        platform: target.platform,
        at: now,
        source: 'api',
        ...data,
      })
      result.updated += 1
    } catch (error) {
      result.failed.push({ projectId: target.projectId, platform: target.platform, reason: (error as Error).message || '未知错误' })
    }
  }
  return result
}
