/**
 * 增长聚合（v4 M5）
 *
 * 输入是 IndexedDB 里的四张表（projects / publishJobs / metricSnapshots / leads）加可选算力账本，
 * 输出全部是可直接渲染的扁平结构 —— 页面只负责画，口径只在这里维护一处。
 *
 * 口径：
 * - 每个（项目 × 平台）取 at 最新的一条快照代表当前数据，避免重复累加；
 * - 「互动」= 赞 + 评 + 藏 + 转（与旧版 interactionOf 一致）；
 * - 有效线索 = stage === 'qualified' 或 'won'；
 * - 算力成本按 projectId 汇总 usage.cost（M6 接入账本前传空数组即 0）。
 */
import type { SyncResult } from '../types'
import { interactionOf, type Lead, type MetricSnapshotRecord, type PublishJob } from './types'
import type { ContentProject, ContentType } from '../content/types'

export interface GrowthUsageInput {
  projectId?: string
  cost?: number
}

export interface GrowthReportInput {
  projects: ContentProject[]
  snapshots: MetricSnapshotRecord[]
  leads: Lead[]
  jobs: PublishJob[]
  usage?: GrowthUsageInput[]
  now?: number
  days?: number
}

export interface GrowthKpi {
  contents: number
  distributed: number
  views: number
  interactions: number
  leads: number
  qualified: number
  won: number
  revenue: number
  costCny: number
  costPerQualifiedLead: number | null
}

export interface ContentPerformanceRow {
  projectId: string
  title: string
  type: ContentType
  status: ContentProject['status']
  platforms: string[]
  views: number
  interactions: number
  leads: number
  qualified: number
  won: number
  revenue: number
  costCny: number
  latestAt?: number
  sources: Array<'api' | 'page' | 'manual'>
  updatedAt: number
}

export interface PlatformPerformanceRow {
  platform: string
  contents: number
  views: number
  interactions: number
  leads: number
  qualified: number
  won: number
  attempts: number
  successes: number
  successRate: number
}

export interface GrowthTrendPoint {
  date: string
  views: number
  interactions: number
  leads: number
}

export interface GrowthReport {
  generatedAt: number
  kpi: GrowthKpi
  contents: ContentPerformanceRow[]
  platforms: PlatformPerformanceRow[]
  trend: GrowthTrendPoint[]
  sourceCounts: { api: number; page: number; manual: number }
}

export function isQualifiedLead(lead: Pick<Lead, 'stage'>): boolean {
  return lead.stage === 'qualified' || lead.stage === 'won'
}

function dayKey(ts: number): string {
  const d = new Date(ts)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

interface ProjectSnapshotIndex {
  /** platform -> 按 at 升序的快照（同一 platform 可能有多条） */
  byPlatform: Map<string, MetricSnapshotRecord[]>
}

function indexSnapshots(snapshots: MetricSnapshotRecord[]): Map<string, ProjectSnapshotIndex> {
  const map = new Map<string, ProjectSnapshotIndex>()
  for (const snap of snapshots) {
    let entry = map.get(snap.projectId)
    if (!entry) {
      entry = { byPlatform: new Map() }
      map.set(snap.projectId, entry)
    }
    let list = entry.byPlatform.get(snap.platform)
    if (!list) {
      list = []
      entry.byPlatform.set(snap.platform, list)
    }
    list.push(snap)
  }
  for (const entry of map.values()) {
    for (const list of entry.byPlatform.values()) list.sort((a, b) => a.at - b.at)
  }
  return map
}

function latestByPlatform(entry: ProjectSnapshotIndex | undefined): Record<string, MetricSnapshotRecord> {
  const out: Record<string, MetricSnapshotRecord> = {}
  if (!entry) return out
  for (const [platform, list] of entry.byPlatform) {
    if (list.length) out[platform] = list[list.length - 1]
  }
  return out
}

export function buildGrowthReport(input: GrowthReportInput): GrowthReport {
  const now = input.now ?? Date.now()
  const days = Math.max(1, input.days ?? 14)
  const index = indexSnapshots(input.snapshots)

  const costByProject = new Map<string, number>()
  for (const item of input.usage || []) {
    if (!item.projectId) continue
    costByProject.set(item.projectId, (costByProject.get(item.projectId) || 0) + (Number(item.cost) || 0))
  }

  const leadsByProject = new Map<string, Lead[]>()
  for (const lead of input.leads) {
    if (!lead.projectId) continue
    const list = leadsByProject.get(lead.projectId) || []
    list.push(lead)
    leadsByProject.set(lead.projectId, list)
  }

  const sourceCounts = { api: 0, page: 0, manual: 0 }
  for (const snap of input.snapshots) {
    if (snap.source === 'api') sourceCounts.api += 1
    else if (snap.source === 'page') sourceCounts.page += 1
    else if (snap.source === 'manual') sourceCounts.manual += 1
  }

  const rows: ContentPerformanceRow[] = []
  const platformMap = new Map<string, PlatformPerformanceRow>()

  const ensurePlatform = (platform: string): PlatformPerformanceRow => {
    let row = platformMap.get(platform)
    if (!row) {
      row = { platform, contents: 0, views: 0, interactions: 0, leads: 0, qualified: 0, won: 0, attempts: 0, successes: 0, successRate: 0 }
      platformMap.set(platform, row)
    }
    return row
  }

  // 平台成功率来自发布任务结果（全部任务合并统计）
  for (const job of input.jobs) {
    for (const result of job.results || []) {
      const row = ensurePlatform(result.platform)
      row.attempts += 1
      if (result.success) row.successes += 1
    }
  }

  const totalLeadsByPlatform = new Map<string, number>()
  for (const lead of input.leads) {
    if (!lead.platform) continue
    totalLeadsByPlatform.set(lead.platform, (totalLeadsByPlatform.get(lead.platform) || 0) + 1)
  }

  let totalViews = 0
  let totalInteractions = 0
  let totalCost = 0
  let totalQualified = 0
  let totalWon = 0
  let totalRevenue = 0
  let distributed = 0

  for (const project of input.projects) {
    const snapshotIndex = index.get(project.id)
    const latest = latestByPlatform(snapshotIndex)
    const platforms = Object.keys(latest)
    // 没有快照但有发布成功记录的平台也要算进「已分发」
    const jobPlatforms = new Set<string>()
    for (const job of input.jobs) {
      if (job.projectId !== project.id) continue
      for (const r of job.results || []) if (r.success) jobPlatforms.add(r.platform)
    }
    for (const p of jobPlatforms) if (!platforms.includes(p)) platforms.push(p)

    let views = 0
    let interactions = 0
    const sources = new Set<'api' | 'page' | 'manual'>()
    let latestAt: number | undefined
    for (const platform of Object.keys(latest)) {
      const snap = latest[platform]
      views += snap.views || 0
      interactions += interactionOf(snap)
      sources.add(snap.source)
      if (!latestAt || snap.at > latestAt) latestAt = snap.at
      const prow = ensurePlatform(platform)
      prow.contents += 1
      prow.views += snap.views || 0
      prow.interactions += interactionOf(snap)
    }

    const relatedLeads = leadsByProject.get(project.id) || []
    const qualified = relatedLeads.filter(isQualifiedLead).length
    const won = relatedLeads.filter(l => l.stage === 'won').length
    const revenue = relatedLeads.filter(l => l.stage === 'won').reduce((sum, l) => sum + (l.amount || 0), 0)
    const costCny = costByProject.get(project.id) || 0

    for (const lead of relatedLeads) {
      if (!lead.platform) continue
      const prow = ensurePlatform(lead.platform)
      prow.leads += 1
      if (isQualifiedLead(lead)) prow.qualified += 1
      if (lead.stage === 'won') prow.won += 1
    }

    const hasPublished = jobPlatforms.size > 0 || platforms.length > 0
    if (hasPublished) distributed += 1

    totalViews += views
    totalInteractions += interactions
    totalCost += costCny
    totalQualified += qualified
    totalWon += won
    totalRevenue += revenue

    rows.push({
      projectId: project.id,
      title: project.title || '未命名内容',
      type: project.type,
      status: project.status,
      platforms,
      views,
      interactions,
      leads: relatedLeads.length,
      qualified,
      won,
      revenue,
      costCny,
      latestAt,
      sources: [...sources],
      updatedAt: project.updatedAt,
    })
  }

  // 线索平台字段缺失时（未知归属），不硬分给某平台
  const platforms = [...platformMap.values()]
    .map(row => {
      const totalLeads = totalLeadsByPlatform.get(row.platform)
      const merged = totalLeads && totalLeads > row.leads ? { ...row, leads: totalLeads } : row
      return {
        ...merged,
        successRate: merged.attempts ? merged.successes / merged.attempts : 0,
      }
    })
    .sort((a, b) => b.views - a.views || b.leads - a.leads)

  rows.sort(
    (a, b) =>
      b.qualified - a.qualified ||
      b.won - a.won ||
      b.leads - a.leads ||
      b.views - a.views ||
      b.updatedAt - a.updatedAt
  )

  // 趋势：过去 N 天每天的累计阅读/互动（按天结束时的最新快照）与当天新增线索
  const trend: GrowthTrendPoint[] = []
  const dayMs = 86400000
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  for (let i = days - 1; i >= 0; i--) {
    const dayStart = start.getTime() - i * dayMs
    const dayEnd = dayStart + dayMs - 1
    let views = 0
    let interactions = 0
    for (const project of input.projects) {
      const entry = index.get(project.id)
      if (!entry) continue
      for (const list of entry.byPlatform.values()) {
        let last: MetricSnapshotRecord | undefined
        for (const snap of list) {
          if (snap.at <= dayEnd) last = snap
          else break
        }
        if (last) {
          views += last.views || 0
          interactions += interactionOf(last)
        }
      }
    }
    const dayLeads = input.leads.filter(l => l.createdAt >= dayStart && l.createdAt <= dayEnd).length
    trend.push({ date: dayKey(dayStart), views, interactions, leads: dayLeads })
  }

  return {
    generatedAt: now,
    kpi: {
      contents: input.projects.length,
      distributed,
      views: totalViews,
      interactions: totalInteractions,
      leads: input.leads.length,
      qualified: totalQualified,
      won: totalWon,
      revenue: totalRevenue,
      costCny: totalCost,
      costPerQualifiedLead: totalQualified > 0 ? totalCost / totalQualified : null,
    },
    contents: rows,
    platforms,
    trend,
    sourceCounts,
  }
}

// ---------------------------------------------------------------------------
// 资料回报（知识引用 → 线索/成交）
// ---------------------------------------------------------------------------

export interface KnowledgeRoiRow {
  docId: string
  title: string
  citedBy: number
  qualifiedLeads: number
  won: number
  revenue: number
}

export interface KnowledgeGap {
  text: string
  count: number
  platform?: string
}

export interface KnowledgeRoiReport {
  rows: KnowledgeRoiRow[]
  gaps: KnowledgeGap[]
}

export function buildKnowledgeRoi(projects: ContentProject[], leads: Lead[]): KnowledgeRoiReport {
  const byProject = new Map(projects.map(p => [p.id, p]))
  const rows = new Map<string, KnowledgeRoiRow>()
  const citedProjects = new Map<string, Set<string>>()

  for (const project of projects) {
    const seen = new Set<string>()
    for (const ref of project.knowledgeRefs || []) {
      if (seen.has(ref.docId)) continue
      seen.add(ref.docId)
      let row = rows.get(ref.docId)
      if (!row) {
        row = { docId: ref.docId, title: ref.title || '未命名资料', citedBy: 0, qualifiedLeads: 0, won: 0, revenue: 0 }
        rows.set(ref.docId, row)
      }
      row.citedBy += 1
      let set = citedProjects.get(ref.docId)
      if (!set) {
        set = new Set()
        citedProjects.set(ref.docId, set)
      }
      set.add(project.id)
    }
  }

  for (const lead of leads) {
    if (!lead.projectId) continue
    const project = byProject.get(lead.projectId)
    if (!project) continue
    const docIds = new Set((project.knowledgeRefs || []).map(ref => ref.docId))
    for (const docId of docIds) {
      const row = rows.get(docId)
      if (!row) continue
      if (isQualifiedLead(lead)) row.qualifiedLeads += 1
      if (lead.stage === 'won') {
        row.won += 1
        row.revenue += lead.amount || 0
      }
    }
  }

  // 资料缺口：没有归到任何项目、但写了内容的小线索，就是用户问了但现有资料接不住的问题
  const gapMap = new Map<string, KnowledgeGap>()
  for (const lead of leads) {
    const text = (lead.text || '').trim()
    if (!text || lead.projectId) continue
    const key = text.slice(0, 40).replace(/\s+/g, ' ')
    const existing = gapMap.get(key)
    if (existing) existing.count += 1
    else gapMap.set(key, { text: text.slice(0, 120), count: 1, platform: lead.platform })
  }

  return {
    rows: [...rows.values()].sort(
      (a, b) => b.qualifiedLeads - a.qualifiedLeads || b.won - a.won || b.citedBy - a.citedBy
    ),
    gaps: [...gapMap.values()].sort((a, b) => b.count - a.count).slice(0, 20),
  }
}

/** 发布结果里可用于建归因码/效果目标的成功项（排除草稿与无链接） */
export function publishedResultsOf(results: SyncResult[]): SyncResult[] {
  return (results || []).filter(r => r.success && r.draftOnly === false && !!r.postUrl)
}
