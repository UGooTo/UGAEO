/**
 * 总控台聚合（纯函数，口径只在这里维护一处）
 *
 * 输入是 IndexedDB 的 projects / publishJobs / metricSnapshots，
 * 输出各平台的阅读、互动、近 7 日变化与最新一篇发布，供「创作数据」面板直接渲染。
 *
 * 口径：
 * - 每个（项目 × 平台）取 at 最新的一条快照代表当前数据，避免重复累加；
 * - 互动 = 赞 + 评 + 藏 + 转（与 core 的 interactionOf 一致）；
 * - 近 7 日变化 = 最新快照阅读 − 7 天前（含）最近一条快照阅读；项目没有 7 天前快照时不计入；
 * - 最新发布优先取发布成功（非草稿）的 publishJob，没有时退回最新快照。
 */
import { interactionOf, type ContentProject, type MetricSnapshotRecord, type PublishJob } from '@ugaeo/core'

const DAY_MS = 24 * 60 * 60 * 1000

export interface PlatformDataRow {
  platform: string
  /** 有数据（快照）的项目数 */
  contents: number
  views: number
  interactions: number
  /** 近 7 日阅读变化；没有可对比的历史快照时为 null */
  delta7d: number | null
  latestTitle: string | null
  latestAt: number | null
}

export interface PlatformDataInput {
  snapshots: MetricSnapshotRecord[]
  jobs: PublishJob[]
  projects: ContentProject[]
  now?: number
}

/** 一天里的问候语（总控台标题） */
export function greetingOf(hour: number): string {
  if (hour >= 23 || hour < 5) return '夜深了'
  if (hour < 9) return '早上好'
  if (hour < 12) return '上午好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

export function buildPlatformData(input: PlatformDataInput): PlatformDataRow[] {
  const now = input.now ?? Date.now()
  const weekAgo = now - 7 * DAY_MS
  const titleByProject = new Map(input.projects.map(project => [project.id, project.title || '未命名内容']))

  const snapshotsByProjectPlatform = new Map<string, MetricSnapshotRecord[]>()
  const platformSet = new Set<string>()
  for (const snap of input.snapshots) {
    if (!snap.platform) continue
    platformSet.add(snap.platform)
    const key = `${snap.projectId}|${snap.platform}`
    const list = snapshotsByProjectPlatform.get(key) || []
    list.push(snap)
    snapshotsByProjectPlatform.set(key, list)
  }
  for (const list of snapshotsByProjectPlatform.values()) list.sort((a, b) => a.at - b.at)

  // 最新一次「发布成功且非草稿」的任务结果，按平台找最近一条
  const latestPublishByPlatform = new Map<string, { title: string; at: number }>()
  for (const job of input.jobs) {
    const at = job.finishedAt || job.startedAt || 0
    for (const result of job.results || []) {
      if (!result.success || result.draftOnly !== false || !result.platform) continue
      platformSet.add(result.platform)
      const title = titleByProject.get(job.projectId) || '未命名内容'
      const current = latestPublishByPlatform.get(result.platform)
      if (!current || at > current.at) latestPublishByPlatform.set(result.platform, { title, at })
    }
  }

  const rows: PlatformDataRow[] = []
  for (const platform of platformSet) {
    let contents = 0
    let views = 0
    let interactions = 0
    let deltaSum = 0
    let deltaComparable = false
    let latestSnapshotAt = 0
    let latestSnapshotTitle: string | null = null

    for (const [key, list] of snapshotsByProjectPlatform) {
      const [projectId, snapPlatform] = key.split('|')
      if (snapPlatform !== platform || !list.length) continue
      const latest = list[list.length - 1]
      contents += 1
      views += latest.views || 0
      interactions += interactionOf(latest)
      if (latest.at > latestSnapshotAt) {
        latestSnapshotAt = latest.at
        latestSnapshotTitle = titleByProject.get(projectId) || null
      }
      // 7 天前（含）最近的一条快照；与最新快照是同一项目同一时点则不参与对比
      let baseline: MetricSnapshotRecord | null = null
      for (const snap of list) {
        if (snap.at <= weekAgo) baseline = snap
      }
      if (baseline && baseline !== latest) {
        deltaSum += (latest.views || 0) - (baseline.views || 0)
        deltaComparable = true
      }
    }

    const latestPublish = latestPublishByPlatform.get(platform)
    const latestTitle = latestPublish?.title || latestSnapshotTitle
    const latestAt = latestPublish?.at || latestSnapshotAt || null
    rows.push({
      platform,
      contents,
      views,
      interactions,
      delta7d: deltaComparable ? deltaSum : null,
      latestTitle,
      latestAt,
    })
  }

  rows.sort((a, b) => b.views - a.views || b.contents - a.contents || a.platform.localeCompare(b.platform))
  return rows
}
