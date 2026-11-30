/**
 * 效果聚合
 *
 * 输入是「内容档案 + 询盘」，输出全部是可直接喂给图表的扁平结构，
 * 让页面只负责画、不负责算 —— 这样口径只有一处，导出 CSV 与看板不会对不上。
 */

import { interactionOf, isEffectiveTarget, type ContentRecord, type Inquiry } from './types'
import { buildTrackingCode } from './attribution'

export interface Kpi {
  contents: number
  targets: number
  published: number
  draft: number
  views: number
  interactions: number
  inquiries: number
  won: number
  revenue: number
  /** 阅读最高的平台（没有数据时为 undefined） */
  bestPlatform?: string
}

export interface PlatformStat {
  platform: string
  contents: number
  views: number
  interactions: number
  inquiries: number
}

export interface TrendPoint {
  /** YYYY-MM-DD */
  date: string
  views: number
  interactions: number
  inquiries: number
}

export interface ContentStat {
  contentId: string
  title: string
  platforms: number
  views: number
  interactions: number
  inquiries: number
  createdAt: number
}

export interface ChannelStat {
  channel: Inquiry['channel']
  count: number
}

function sumOf(record: ContentRecord) {
  let views = 0
  let interactions = 0
  for (const target of record.targets) {
    const snap = record.latest[target.platform]
    if (!snap) continue
    views += snap.views || 0
    interactions += interactionOf(snap)
  }
  return { views, interactions }
}

/** 询盘反查内容：优先用 contentId，其次用归因码 */
export function resolveInquiryContent(
  inquiry: Inquiry,
  records: ContentRecord[],
): ContentRecord | undefined {
  if (inquiry.contentId) {
    const hit = records.find(r => r.contentId === inquiry.contentId)
    if (hit) return hit
  }
  if (inquiry.code) {
    return records.find(r =>
      r.targets.some(t => (t.code || buildTrackingCode(r.contentId, t.platform)) === inquiry.code),
    )
  }
  return undefined
}

export function summarize(records: ContentRecord[], inquiries: Inquiry[]): Kpi {
  let views = 0
  let interactions = 0
  let targets = 0
  let published = 0
  let draft = 0

  for (const record of records) {
    const s = sumOf(record)
    views += s.views
    interactions += s.interactions
    targets += record.targets.length
    for (const t of record.targets) {
      if (isEffectiveTarget(t)) published += 1
      else draft += 1
    }
  }

  const wonList = inquiries.filter(i => i.stage === 'won')
  const revenue = wonList.reduce((acc, i) => acc + (i.amount || 0), 0)

  const platformViews = new Map<string, number>()
  for (const record of records) {
    for (const target of record.targets) {
      const v = record.latest[target.platform]?.views || 0
      platformViews.set(target.platform, (platformViews.get(target.platform) || 0) + v)
    }
  }
  let bestPlatform: string | undefined
  let bestViews = -1
  for (const [platform, v] of platformViews) {
    if (v > bestViews) {
      bestViews = v
      bestPlatform = platform
    }
  }

  return {
    contents: records.length,
    targets,
    published,
    draft,
    views,
    interactions,
    inquiries: inquiries.length,
    won: wonList.length,
    revenue,
    bestPlatform: bestViews > 0 ? bestPlatform : undefined,
  }
}

export function byPlatform(records: ContentRecord[], inquiries: Inquiry[]): PlatformStat[] {
  const map = new Map<string, PlatformStat>()
  const ensure = (platform: string) => {
    let row = map.get(platform)
    if (!row) {
      row = { platform, contents: 0, views: 0, interactions: 0, inquiries: 0 }
      map.set(platform, row)
    }
    return row
  }

  for (const record of records) {
    for (const target of record.targets) {
      const row = ensure(target.platform)
      row.contents += 1
      const snap = record.latest[target.platform]
      row.views += snap?.views || 0
      row.interactions += interactionOf(snap)
    }
  }
  for (const inquiry of inquiries) {
    const platform = inquiry.platform || resolveInquiryContent(inquiry, records)?.targets[0]?.platform
    if (platform) ensure(platform).inquiries += 1
  }

  return [...map.values()].sort((a, b) => b.views - a.views || b.inquiries - a.inquiries)
}

function dayKey(ts: number): string {
  const d = new Date(ts)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

/** 某平台在指定时刻（当天结束）的累计值：取 at <= 该时刻的最后一条快照 */
function valueAt(snapshots: { at: number; views?: number }[] | undefined, cutoff: number): number {
  if (!snapshots?.length) return 0
  let value = 0
  for (const snap of snapshots) {
    if (snap.at <= cutoff) value = snap.views || 0
    else break
  }
  return value
}

/**
 * 阅读增长曲线
 *
 * 快照是「累计值」，所以某天的总量 = 每个（内容 × 平台）在该天结束时的最后一条快照之和。
 * 这样曲线不会因为重复记录而虚高。
 */
export function trendSeries(
  records: ContentRecord[],
  inquiries: Inquiry[],
  days = 14,
  now = Date.now(),
): TrendPoint[] {
  const points: TrendPoint[] = []
  const dayMs = 86400000
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)

  for (let i = days - 1; i >= 0; i--) {
    const dayStart = start.getTime() - i * dayMs
    const dayEnd = dayStart + dayMs - 1
    let views = 0
    let interactions = 0
    for (const record of records) {
      for (const target of record.targets) {
        const series = record.trend[target.platform]
        views += valueAt(series, dayEnd)
        if (series) {
          let last: (typeof series)[number] | undefined
          for (const snap of series) {
            if (snap.at <= dayEnd) last = snap
            else break
          }
          interactions += interactionOf(last)
        }
      }
    }
    const dayInquiries = inquiries.filter(i => i.at >= dayStart && i.at <= dayEnd).length
    points.push({ date: dayKey(dayStart), views, interactions, inquiries: dayInquiries })
  }
  return points
}

export function contentStats(records: ContentRecord[], inquiries: Inquiry[]): ContentStat[] {
  return records
    .map(record => {
      const s = sumOf(record)
      const related = inquiries.filter(
        i => resolveInquiryContent(i, [record])?.contentId === record.contentId,
      ).length
      return {
        contentId: record.contentId,
        title: record.title,
        platforms: record.targets.length,
        views: s.views,
        interactions: s.interactions,
        inquiries: related,
        createdAt: record.createdAt,
      }
    })
    .sort((a, b) => b.views - a.views || b.inquiries - a.inquiries)
}

export function channelBreakdown(inquiries: Inquiry[]): ChannelStat[] {
  const map = new Map<Inquiry['channel'], number>()
  for (const i of inquiries) map.set(i.channel, (map.get(i.channel) || 0) + 1)
  return [...map.entries()]
    .map(([channel, count]) => ({ channel, count }))
    .sort((a, b) => b.count - a.count)
}

/**
 * 漏斗：阅读 → 互动 → 询盘 → 成交
 *
 * 刻意不放「分发成功」：那是次数，阅读是人数×次数，量纲不同，
 * 混在一张图里会出现「阅读 2000、分发 8」的倒挂，看不出留存关系。
 */
export function funnel(kpi: Kpi): { label: string; value: number }[] {
  return [
    { label: '阅读', value: kpi.views },
    { label: '互动', value: kpi.interactions },
    { label: '询盘', value: kpi.inquiries },
    { label: '成交', value: kpi.won },
  ]
}

/** 图表/表格里的紧凑数字：1234 → 1.2k，12345 → 1.2w */
export function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const abs = Math.abs(n)
  if (abs >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}w`
  if (abs >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return String(Math.round(n))
}

/** 转化率（%），分母为 0 时返回 0 而不是 NaN */
export function rate(numerator: number, denominator: number): number {
  if (!denominator) return 0
  return (numerator / denominator) * 100
}
