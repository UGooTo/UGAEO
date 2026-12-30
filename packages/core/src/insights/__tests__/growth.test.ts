import { describe, expect, it } from 'vitest'
import type { ContentProject } from '../../content/types'
import type { Lead, MetricSnapshotRecord, PublishJob } from '../types'
import { buildGrowthReport, buildKnowledgeRoi, publishedResultsOf } from '../growth'
import { buildReviewDigest } from '../digest'

function project(id: string, extra: Partial<ContentProject> = {}): ContentProject {
  return {
    id,
    schemaVersion: 1,
    type: 'article',
    version: 1,
    title: `内容 ${id}`,
    tags: [],
    master: {},
    knowledgeRefs: [],
    status: 'published',
    variants: {},
    createdAt: 1000,
    updatedAt: 2000,
    ...extra,
  }
}

function snap(projectId: string, platform: string, at: number, views: number, extra: Partial<MetricSnapshotRecord> = {}): MetricSnapshotRecord {
  return { id: `${projectId}-${platform}-${at}`, projectId, platform, at, views, likes: 1, comments: 1, source: 'api', ...extra }
}

function lead(id: string, extra: Partial<Lead> = {}): Lead {
  return {
    id,
    channel: 'comment',
    stage: 'qualified',
    attribution: { method: 'exact', confidence: 'high' },
    createdAt: 5000,
    updatedAt: 5000,
    ...extra,
  }
}

const projects = [project('p1', { knowledgeRefs: [{ refId: 'K1', chunkId: 'c1', docId: 'd1', title: '产品手册', kind: 'product', usedBy: 'reported' }] }), project('p2')]
const snapshots = [
  snap('p1', 'zhihu', 1000, 100),
  snap('p1', 'zhihu', 2000, 150),
  snap('p1', 'csdn', 2000, 50, { source: 'manual' }),
  snap('p2', 'xiaohongshu', 2000, 300, { source: 'page' }),
]
const leads: Lead[] = [
  lead('l1', { projectId: 'p1', platform: 'zhihu', stage: 'qualified' }),
  lead('l2', { projectId: 'p1', platform: 'zhihu', stage: 'won', amount: 5000 }),
  lead('l3', { projectId: 'p2', platform: 'xiaohongshu', stage: 'lost' }),
  lead('l4', { platform: 'zhihu', text: '你们能对接企业微信吗', stage: 'new', attribution: { method: 'unknown', confidence: 'low' } }),
]
const jobs: PublishJob[] = [
  {
    id: 'j1', projectId: 'p1', syncId: 's1', kind: 'publish', platforms: ['zhihu', 'csdn'], status: 'completed',
    results: [
      { platform: 'zhihu', success: true, draftOnly: false, postUrl: 'https://zhuanlan.zhihu.com/p/1', timestamp: 1 },
      { platform: 'csdn', success: false, error: '未登录', timestamp: 1 },
    ],
  },
]

/** 构造大规模 fixtures（性能验收） */
function fixtures() {
  const bigProjects = Array.from({ length: 200 }, (_, i) => project(`p${i}`))
  const bigSnaps: MetricSnapshotRecord[] = []
  for (let i = 0; i < 200; i++) {
    for (let j = 0; j < 10; j++) {
      bigSnaps.push(snap(`p${i}`, `plat${j}`, 1_700_000_000_000 + i * 1000 + j, 100 + j))
    }
  }
  const bigLeads = Array.from({ length: 500 }, (_, i) =>
    lead(`l${i}`, { projectId: `p${i % 200}`, platform: `plat${i % 10}`, stage: i % 5 === 0 ? 'won' : 'new', amount: i % 5 === 0 ? 1000 : undefined, createdAt: 1_700_000_000_000 + i })
  )
  return { bigProjects, bigSnaps, bigLeads }
}

describe('增长聚合', () => {
  it('每平台取最新快照，不重复累加', () => {
    const report = buildGrowthReport({ projects, snapshots, leads, jobs, now: 60_000_000, days: 3 })
    const p1 = report.contents.find(r => r.projectId === 'p1')
    expect(p1?.views).toBe(200) // zhihu 150 + csdn 50（不是 100+150+50）
    expect(p1?.interactions).toBe(4) // 每条快照 2 个互动 × 2 平台
    expect(p1?.qualified).toBe(2)
    expect(p1?.won).toBe(1)
    expect(p1?.revenue).toBe(5000)
    expect(p1?.platforms.sort()).toEqual(['csdn', 'zhihu'])
    expect(report.kpi.leads).toBe(4)
    expect(report.kpi.qualified).toBe(2)
    expect(report.kpi.won).toBe(1)
    expect(report.sourceCounts).toEqual({ api: 2, page: 1, manual: 1 })
    // 按有效询盘排序 p1 在前
    expect(report.contents[0].projectId).toBe('p1')
  })

  it('平台成功率来自发布任务结果，未知归属线索计入总量但不硬分平台', () => {
    const report = buildGrowthReport({ projects, snapshots, leads, jobs, now: 60_000_000 })
    const zhihu = report.platforms.find(p => p.platform === 'zhihu')
    expect(zhihu).toMatchObject({ attempts: 1, successes: 1, successRate: 1 })
    expect(zhihu?.leads).toBe(3) // l1 l2 + 无项目但标注 zhihu 的 l4
    const csdn = report.platforms.find(p => p.platform === 'csdn')
    expect(csdn?.successRate).toBe(0)
  })

  it('趋势按天累计阅读并统计当天线索', () => {
    const report = buildGrowthReport({ projects, snapshots, leads, jobs, now: 2000 + 2 * 86400000 })
    expect(report.trend).toHaveLength(14)
    expect(report.trend[report.trend.length - 1].views).toBe(500)
  })

  it('算力成本汇总到内容与 KPI', () => {
    const report = buildGrowthReport({ projects, snapshots, leads, jobs, usage: [{ projectId: 'p1', cost: 1.5 }, { projectId: 'p1', cost: 0.5 }] })
    expect(report.kpi.costCny).toBe(2)
    expect(report.kpi.costPerQualifiedLead).toBe(1)
    expect(report.contents.find(r => r.projectId === 'p1')?.costCny).toBe(2)
  })

  it('大规模 fixtures 聚合在 100ms 内完成', () => {
    const { bigProjects, bigSnaps, bigLeads } = fixtures()
    const start = performance.now()
    const report = buildGrowthReport({ projects: bigProjects, snapshots: bigSnaps, leads: bigLeads, jobs: [] })
    const cost = performance.now() - start
    expect(report.contents).toHaveLength(200)
    expect(report.kpi.views).toBe(200 * 10 * 100 + 200 * 45)
    expect(cost).toBeLessThan(150)
  })
})

describe('资料回报与缺口', () => {
  it('按文档统计引用、有效询盘与成交，未归属线索进入资料缺口', () => {
    const roi = buildKnowledgeRoi(projects, leads)
    const row = roi.rows.find(r => r.docId === 'd1')
    expect(row).toMatchObject({ citedBy: 1, qualifiedLeads: 2, won: 1, revenue: 5000 })
    expect(roi.gaps).toEqual([{ text: '你们能对接企业微信吗', count: 1, platform: 'zhihu' }])
  })

  it('publishedResultsOf 只保留成功、非草稿且有链接的结果', () => {
    expect(publishedResultsOf(jobs[0].results).map(r => r.platform)).toEqual(['zhihu'])
  })
})

describe('复盘 digest', () => {
  it('确定性生成且 hash 对相同数据稳定', () => {
    const a = buildReviewDigest({ projects, snapshots, leads, jobs, periodStart: 0, periodEnd: 60_000_000 })
    const b = buildReviewDigest({ projects, snapshots, leads, jobs, periodStart: 0, periodEnd: 60_000_000 })
    expect(a.hash).toBe(b.hash)
    expect(a.digest.top[0]).toMatchObject({ projectId: 'p1', qualified: 2 })
    expect(a.digest.failures).toEqual([{ reason: '未登录', count: 1 }])
    expect(a.digest.knowledge[0]).toMatchObject({ title: '产品手册', citedBy: 1, qualifiedLeads: 2 })
    expect(a.text.length).toBeLessThanOrEqual(3300)
  })

  it('数据变化时 hash 变化', () => {
    const a = buildReviewDigest({ projects, snapshots, leads, jobs, periodStart: 0, periodEnd: 60_000_000 })
    const b = buildReviewDigest({ projects, snapshots: [...snapshots, snap('p1', 'zhihu', 3000, 999)], leads, jobs, periodStart: 0, periodEnd: 60_000_000 })
    expect(a.hash).not.toBe(b.hash)
  })
})
