/**
 * 潜力自检校准 + 模板实测（v5.2）
 *
 * 两个闭环都只读本地已有数据：
 * 1) 校准：每条带 potentialCheck 且有阅读快照的内容 → 等级 vs 实际阅读（样本 ≥ 10 才展示结论，
 *    相关性低于 0.2 时提示「分数只作参考」）；
 * 2) 模板实测：按 project.meta.templateId 关联已发布项目，算「已用 N 次 · 平均阅读 X」。
 */
import type { ContentProject } from '../content/types'
import type { Lead, MetricSnapshotRecord } from '../insights/types'
import type { PotentialLevel } from '../topics/types'
import type { PotentialCheck } from './potential'

export const CALIBRATION_MIN_SAMPLE = 10
/** 低于该秩相关时提示分数仅供内部参考 */
export const CALIBRATION_WEAK_RHO = 0.2

export interface CalibrationSample {
  level: PotentialLevel
  score: number
  views: number
  interactions: number
  leads: number
}

export interface CalibrationGroup {
  level: PotentialLevel
  count: number
  avgViews: number
  avgInteractions: number
  avgLeads: number
}

export interface CalibrationResult {
  sampleCount: number
  minSample: number
  sufficient: boolean
  groups: CalibrationGroup[]
  /** score 与实际阅读的 Spearman 秩相关（n ≥ 5 且两列都有方差才有值） */
  spearman: number | null
  status: 'collect-more' | 'weak' | 'ok'
  message: string
}

export interface TemplateStat {
  /** 用到该模板的内容数（草稿也算） */
  uses: number
  /** 有阅读快照的内容数 */
  published: number
  avgViews: number | null
  avgLeads: number | null
}

function toNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** 从项目 meta 读出之前保存的自检结果；格式不合法返回 null */
export function readPotentialCheck(project: Pick<ContentProject, 'meta'>): PotentialCheck | null {
  const meta = project.meta as Record<string, unknown> | undefined
  const raw = meta?.potentialCheck
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const level = record.level
  const score = toNumber(record.score)
  if (level !== 'high' && level !== 'medium' && level !== 'low') return null
  if (score === undefined) return null
  const dimsRaw = (record.dimensions || {}) as Record<string, unknown>
  const reasonsRaw = Array.isArray(record.reasons) ? record.reasons : []
  const suggestionsRaw = Array.isArray(record.suggestions) ? record.suggestions : []
  return {
    level,
    score: Math.max(0, Math.min(100, Math.round(score))),
    summary: typeof record.summary === 'string' ? record.summary : '',
    dimensions: {
      hot: toNumber(dimsRaw.hot) ?? 0,
      platform: toNumber(dimsRaw.platform) ?? 0,
      title: toNumber(dimsRaw.title) ?? 0,
      structure: toNumber(dimsRaw.structure) ?? 0,
      history: toNumber(dimsRaw.history) ?? 0,
    },
    reasons: reasonsRaw.filter((item): item is string => typeof item === 'string').slice(0, 4),
    suggestions: suggestionsRaw
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map(item => ({
        text: typeof item.text === 'string' ? item.text : '',
        ...(typeof item.action === 'string'
          ? { action: item.action as NonNullable<PotentialCheck['suggestions'][number]['action']> }
          : {}),
      }))
      .filter(item => item.text)
      .slice(0, 3),
    checkedAt: toNumber(record.checkedAt) ?? 0,
  }
}

function projectTemplateId(project: ContentProject): string {
  const meta = project.meta as Record<string, unknown> | undefined
  return typeof meta?.templateId === 'string' ? meta.templateId : ''
}

function latestSnapshotsByPlatform(
  snapshots: MetricSnapshotRecord[],
  projectId: string
): Map<string, MetricSnapshotRecord> {
  const map = new Map<string, MetricSnapshotRecord>()
  for (const snap of snapshots) {
    if (snap.projectId !== projectId) continue
    const prev = map.get(snap.platform)
    if (!prev || (snap.at || 0) > (prev.at || 0)) map.set(snap.platform, snap)
  }
  return map
}

function interactionsOf(snapshot: MetricSnapshotRecord): number {
  return (
    (snapshot.likes || 0) +
    (snapshot.comments || 0) +
    (snapshot.collects || 0) +
    (snapshot.shares || 0)
  )
}

/** 把内容项目 + 快照 + 线索整理成校准样本（只含有 potentialCheck 且有阅读快照的项目） */
export function buildCalibrationSamples(
  projects: ContentProject[],
  snapshots: MetricSnapshotRecord[],
  leads: Lead[] = []
): CalibrationSample[] {
  const leadCount = new Map<string, number>()
  for (const lead of leads) {
    if (!lead.projectId) continue
    leadCount.set(lead.projectId, (leadCount.get(lead.projectId) || 0) + 1)
  }
  const out: CalibrationSample[] = []
  for (const project of projects) {
    const check = readPotentialCheck(project)
    if (!check) continue
    let views = 0
    let interactions = 0
    let hasViews = false
    for (const snap of latestSnapshotsByPlatform(snapshots, project.id).values()) {
      if (typeof snap.views === 'number') {
        views += snap.views
        hasViews = true
      }
      interactions += interactionsOf(snap)
    }
    if (!hasViews) continue
    out.push({
      level: check.level,
      score: check.score,
      views,
      interactions,
      leads: leadCount.get(project.id) || 0,
    })
  }
  return out
}

/** 平均秩（并列取均值），用于 Spearman */
function averageRanks(values: number[]): number[] {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value)
  const ranks = new Array<number>(values.length)
  let i = 0
  while (i < order.length) {
    let j = i
    while (j + 1 < order.length && order[j + 1].value === order[i].value) j += 1
    const avg = (i + j) / 2 + 1
    for (let k = i; k <= j; k += 1) ranks[order[k].index] = avg
    i = j + 1
  }
  return ranks
}

function pearson(left: number[], right: number[]): number | null {
  const n = left.length
  if (n < 2 || right.length !== n) return null
  const meanLeft = left.reduce((sum, value) => sum + value, 0) / n
  const meanRight = right.reduce((sum, value) => sum + value, 0) / n
  let numerator = 0
  let denomLeft = 0
  let denomRight = 0
  for (let i = 0; i < n; i += 1) {
    const dl = left[i] - meanLeft
    const dr = right[i] - meanRight
    numerator += dl * dr
    denomLeft += dl * dl
    denomRight += dr * dr
  }
  if (denomLeft === 0 || denomRight === 0) return null
  return numerator / Math.sqrt(denomLeft * denomRight)
}

/** Spearman 秩相关（n < 5 或任一列无波动返回 null） */
export function spearmanCorrelation(xs: number[], ys: number[]): number | null {
  if (xs.length !== ys.length || xs.length < 5) return null
  const rho = pearson(averageRanks(xs), averageRanks(ys))
  if (rho === null) return null
  return Math.round(rho * 100) / 100
}

function average(list: number[]): number {
  if (!list.length) return 0
  return list.reduce((sum, value) => sum + value, 0) / list.length
}

const CALIBRATION_LEVELS: PotentialLevel[] = ['high', 'medium', 'low']

export function evaluateCalibration(samples: CalibrationSample[]): CalibrationResult {
  const sampleCount = samples.length
  const sufficient = sampleCount >= CALIBRATION_MIN_SAMPLE
  const groups: CalibrationGroup[] = []
  for (const level of CALIBRATION_LEVELS) {
    const list = samples.filter(sample => sample.level === level)
    if (!list.length) continue
    groups.push({
      level,
      count: list.length,
      avgViews: Math.round(average(list.map(sample => sample.views))),
      avgInteractions: Math.round(average(list.map(sample => sample.interactions))),
      avgLeads: Math.round(average(list.map(sample => sample.leads)) * 10) / 10,
    })
  }
  const spearman = spearmanCorrelation(
    samples.map(sample => sample.score),
    samples.map(sample => sample.views)
  )

  let status: CalibrationResult['status'] = 'collect-more'
  let message = `样本 n = ${sampleCount} / ${CALIBRATION_MIN_SAMPLE}，继续积累后看等级与实际阅读是否一致`
  if (sufficient) {
    if (spearman === null || spearman < CALIBRATION_WEAK_RHO) {
      status = 'weak'
      message =
        spearman === null
          ? '样本已够，但阅读数据没有波动，暂时无法判断相关性'
          : `自检等级与阅读相关性偏低（ρ = ${spearman.toFixed(2)}），先把自检当改稿提示，不展示分数；连续两周低于 ${CALIBRATION_WEAK_RHO} 可下线分数`
    } else {
      status = 'ok'
      message = `高 / 中 / 低组的实际阅读方向与自检一致（ρ = ${spearman.toFixed(2)}），分数可以继续参考`
    }
  }
  return { sampleCount, minSample: CALIBRATION_MIN_SAMPLE, sufficient, groups, spearman, status, message }
}

/** 模板实测回算：按 project.meta.templateId 关联项目、快照与线索 */
export function computeTemplateStats(
  projects: ContentProject[],
  snapshots: MetricSnapshotRecord[],
  leads: Lead[] = []
): Record<string, TemplateStat> {
  const leadCount = new Map<string, number>()
  for (const lead of leads) {
    if (!lead.projectId) continue
    leadCount.set(lead.projectId, (leadCount.get(lead.projectId) || 0) + 1)
  }
  const bucket = new Map<string, { uses: number; views: number[]; leads: number[] }>()
  for (const project of projects) {
    const templateId = projectTemplateId(project)
    if (!templateId) continue
    const entry = bucket.get(templateId) || { uses: 0, views: [], leads: [] }
    entry.uses += 1
    let views: number | undefined
    for (const snap of latestSnapshotsByPlatform(snapshots, project.id).values()) {
      if (typeof snap.views === 'number') views = (views ?? 0) + snap.views
    }
    if (views !== undefined) {
      entry.views.push(views)
      entry.leads.push(leadCount.get(project.id) || 0)
    }
    bucket.set(templateId, entry)
  }
  const out: Record<string, TemplateStat> = {}
  for (const [templateId, entry] of bucket) {
    out[templateId] = {
      uses: entry.uses,
      published: entry.views.length,
      avgViews: entry.views.length ? Math.round(average(entry.views)) : null,
      avgLeads: entry.leads.length ? Math.round(average(entry.leads) * 10) / 10 : null,
    }
  }
  return out
}
