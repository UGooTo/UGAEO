/**
 * 周复盘 digest（确定性、无 AI）
 *
 * 把一周的数据压成 ≤1200 token 的紧凑 JSON/文本，喂给模型做「结论 + 下一步动作」；
 * 数据没变时 hash 不变，调用方据此跳过重复的 AI 调用（省钱）。
 */
import { hashText } from '../knowledge/hash'
import { buildGrowthReport, buildKnowledgeRoi, type GrowthReportInput } from './growth'
import type { Lead, PublishJob } from './types'
import type { ContentProject } from '../content/types'

export interface ReviewDigestAction {
  title: string
  done?: boolean
}

export interface ReviewDigestInput {
  projects: ContentProject[]
  snapshots: GrowthReportInput['snapshots']
  leads: Lead[]
  jobs: PublishJob[]
  usage?: GrowthReportInput['usage']
  periodStart: number
  periodEnd: number
  previousActions?: ReviewDigestAction[]
}

export interface ReviewDigest {
  period: { start: number; end: number }
  kpi: {
    contents: number
    views: number
    interactions: number
    leads: number
    qualified: number
    won: number
    revenue: number
    costCny: number
  }
  top: Array<{ projectId: string; title: string; views: number; qualified: number; won: number }>
  bottom: Array<{ projectId: string; title: string; views: number; qualified: number }>
  platforms: Array<{ platform: string; views: number; leads: number; successRate: number }>
  knowledge: Array<{ title: string; citedBy: number; qualifiedLeads: number }>
  failures: Array<{ reason: string; count: number }>
  previousActions: ReviewDigestAction[]
}

export interface ReviewDigestResult {
  digest: ReviewDigest
  hash: string
  text: string
}

const MAX_DIGEST_CHARS = 3200

function clip(text: string, max: number): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function failureReasonsOf(jobs: PublishJob[]): Array<{ reason: string; count: number }> {
  const map = new Map<string, number>()
  for (const job of jobs) {
    for (const result of job.results || []) {
      if (result.success) continue
      const reason = clip(result.error || result.message || `${result.platform} 未知失败`, 40)
      map.set(reason, (map.get(reason) || 0) + 1)
    }
  }
  return [...map.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
}

export function buildReviewDigest(input: ReviewDigestInput): ReviewDigestResult {
  const report = buildGrowthReport({
    projects: input.projects,
    snapshots: input.snapshots,
    leads: input.leads,
    jobs: input.jobs,
    usage: input.usage,
    now: input.periodEnd,
  })
  const roi = buildKnowledgeRoi(input.projects, input.leads)

  const sorted = [...report.contents].sort(
    (a, b) => b.qualified - a.qualified || b.won - a.won || b.views - a.views
  )
  const top = sorted.slice(0, 3).map(row => ({
    projectId: row.projectId,
    title: clip(row.title, 40),
    views: row.views,
    qualified: row.qualified,
    won: row.won,
  }))
  const bottom = [...report.contents]
    .filter(row => row.platforms.length > 0)
    .sort((a, b) => a.qualified - b.qualified || a.views - b.views)
    .slice(0, 3)
    .map(row => ({ projectId: row.projectId, title: clip(row.title, 40), views: row.views, qualified: row.qualified }))

  const digest: ReviewDigest = {
    period: { start: input.periodStart, end: input.periodEnd },
    kpi: {
      contents: report.kpi.contents,
      views: report.kpi.views,
      interactions: report.kpi.interactions,
      leads: report.kpi.leads,
      qualified: report.kpi.qualified,
      won: report.kpi.won,
      revenue: report.kpi.revenue,
      costCny: Number(report.kpi.costCny.toFixed(2)),
    },
    top,
    bottom,
    platforms: report.platforms.slice(0, 8).map(p => ({
      platform: p.platform,
      views: p.views,
      leads: p.leads,
      successRate: Number(p.successRate.toFixed(2)),
    })),
    knowledge: roi.rows.slice(0, 5).map(row => ({
      title: clip(row.title, 30),
      citedBy: row.citedBy,
      qualifiedLeads: row.qualifiedLeads,
    })),
    failures: failureReasonsOf(input.jobs),
    previousActions: (input.previousActions || []).slice(0, 8),
  }

  const hash = hashText(JSON.stringify(digest))
  const text = clip(JSON.stringify(digest), MAX_DIGEST_CHARS)
  return { digest, hash, text }
}
