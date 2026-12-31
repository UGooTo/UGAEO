/**
 * 潜力自检校准 + 模板实测（v5.2）
 */
import { describe, expect, it } from 'vitest'
import {
  CALIBRATION_MIN_SAMPLE,
  buildCalibrationSamples,
  computeTemplateStats,
  evaluateCalibration,
  readPotentialCheck,
  spearmanCorrelation,
  type ContentProject,
  type Lead,
  type MetricSnapshotRecord,
  type PotentialCheck,
} from '@ugaeo/core'
import { buildPotentialHistory } from '../src/lib/viral/history'

function makeProject(id: string, extra: Partial<ContentProject> = {}): ContentProject {
  return {
    id,
    schemaVersion: 1,
    type: 'article',
    version: 1,
    title: `文章 ${id}`,
    tags: [],
    master: { markdown: '## 一\n\n正文' },
    knowledgeRefs: [],
    status: 'published',
    variants: {},
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  }
}

function checkOf(level: PotentialCheck['level'], score: number): PotentialCheck {
  return {
    level,
    score,
    summary: '测试结论',
    dimensions: { hot: 10, platform: 12, title: 12, structure: 12, history: 6 },
    reasons: ['命中理由'],
    suggestions: [{ text: '改一下标题', action: 'rewrite-title' }],
    checkedAt: 100,
  }
}

function snap(id: string, projectId: string, platform: string, at: number, views?: number, extra: Partial<MetricSnapshotRecord> = {}): MetricSnapshotRecord {
  return { id, projectId, platform, at, source: 'manual', ...(views !== undefined ? { views } : {}), ...extra }
}

function lead(id: string, projectId?: string): Lead {
  return {
    id,
    ...(projectId ? { projectId } : {}),
    channel: 'comment',
    stage: 'new',
    attribution: { method: 'manual', confidence: 'high' },
    createdAt: 1,
    updatedAt: 1,
  }
}

describe('Spearman 秩相关', () => {
  it('完全正相关为 1，完全负相关为 -1', () => {
    expect(spearmanCorrelation([1, 2, 3, 4, 5], [10, 20, 30, 40, 50])).toBe(1)
    expect(spearmanCorrelation([1, 2, 3, 4, 5], [50, 40, 30, 20, 10])).toBe(-1)
  })

  it('允许并列值（平均秩）且结果落在 -1..1', () => {
    const rho = spearmanCorrelation([1, 1, 2, 3, 4], [10, 12, 20, 30, 40])
    expect(rho).not.toBeNull()
    expect(rho!).toBeGreaterThan(0.9)
    expect(rho!).toBeLessThanOrEqual(1)
  })

  it('样本 < 5 或某列没有波动时返回 null', () => {
    expect(spearmanCorrelation([1, 2, 3], [1, 2, 3])).toBeNull()
    expect(spearmanCorrelation([1, 2, 3, 4, 5], [7, 7, 7, 7, 7])).toBeNull()
    expect(spearmanCorrelation([1, 2, 3, 4, 5], [1, 2, 3])).toBeNull()
  })
})

describe('读取项目里的自检结果', () => {
  it('合法结构可读回；缺失或非法 level 返回 null', () => {
    const project = makeProject('p1', { meta: { potentialCheck: checkOf('high', 82) } })
    const check = readPotentialCheck(project)
    expect(check).not.toBeNull()
    expect(check!.level).toBe('high')
    expect(check!.score).toBe(82)
    expect(readPotentialCheck(makeProject('p2'))).toBeNull()
    expect(readPotentialCheck(makeProject('p3', { meta: { potentialCheck: { level: 'great', score: 90 } } }))).toBeNull()
    expect(readPotentialCheck(makeProject('p4', { meta: { potentialCheck: { level: 'high', score: 'x' } } }))).toBeNull()
  })
})

describe('校准样本组装', () => {
  it('只收有 potentialCheck 且有阅读快照的项目；同平台取最新快照，多平台阅读相加，线索按项目归集', () => {
    const projects = [
      makeProject('a', { meta: { potentialCheck: checkOf('high', 85) } }),
      makeProject('b', { meta: { potentialCheck: checkOf('low', 40) } }),
      makeProject('c', { meta: {} }), // 没有自检结果，不入样本
      makeProject('d', { meta: { potentialCheck: checkOf('medium', 65) } }), // 没有快照，不入样本
    ]
    const snapshots = [
      snap('s1', 'a', 'zhihu', 100, 500, { likes: 10, comments: 2 }),
      snap('s2', 'a', 'zhihu', 200, 1500, { likes: 30, comments: 5, collects: 5 }),
      snap('s3', 'a', 'weixin', 150, 300, { shares: 4 }),
      snap('s4', 'b', 'zhihu', 100, 200),
      snap('s5', 'd', 'zhihu', 100), // 无 views
    ]
    const leads = [lead('l1', 'a'), lead('l2', 'a'), lead('l3', 'b'), lead('l4')]
    const samples = buildCalibrationSamples(projects, snapshots, leads)
    expect(samples).toHaveLength(2)
    const a = samples.find(sample => sample.level === 'high')!
    expect(a.score).toBe(85)
    expect(a.views).toBe(1800)
    expect(a.interactions).toBe(44)
    expect(a.leads).toBe(2)
    const b = samples.find(sample => sample.level === 'low')!
    expect(b.views).toBe(200)
    expect(b.leads).toBe(1)
  })
})

describe('校准结论', () => {
  const sample = (level: PotentialCheck['level'], score: number, views: number) => ({
    level,
    score,
    views,
    interactions: 0,
    leads: 0,
  })

  it('样本不足 = 10 时只提示继续积累，不输出结论', () => {
    const result = evaluateCalibration([sample('high', 90, 1000), sample('low', 40, 100)])
    expect(result.sampleCount).toBe(2)
    expect(result.minSample).toBe(CALIBRATION_MIN_SAMPLE)
    expect(result.sufficient).toBe(false)
    expect(result.status).toBe('collect-more')
    expect(result.message).toContain('2 / 10')
  })

  it('样本够了且方向一致 → ok，并给出各等级均值', () => {
    const samples = [
      sample('high', 90, 1000),
      sample('high', 82, 800),
      sample('medium', 70, 600),
      sample('medium', 64, 500),
      sample('medium', 61, 450),
      sample('medium', 68, 520),
      sample('medium', 72, 640),
      sample('low', 50, 200),
      sample('low', 40, 120),
      sample('low', 30, 80),
    ]
    const result = evaluateCalibration(samples)
    expect(result.sufficient).toBe(true)
    expect(result.status).toBe('ok')
    expect(result.spearman).not.toBeNull()
    expect(result.spearman!).toBeGreaterThanOrEqual(0.2)
    expect(result.groups.map(group => group.level)).toEqual(['high', 'medium', 'low'])
    const high = result.groups.find(group => group.level === 'high')!
    expect(high.count).toBe(2)
    expect(high.avgViews).toBe(900)
    const medium = result.groups.find(group => group.level === 'medium')!
    expect(medium.count).toBe(5)
    expect(medium.avgViews).toBe(542)
    expect(result.message).toContain('ρ =')
  })

  it('样本够了但方向相反 → weak，提示分数只作改稿参考', () => {
    const samples = [
      sample('high', 95, 1000),
      sample('high', 90, 900),
      sample('high', 85, 800),
      sample('high', 82, 700),
      sample('high', 80, 600),
      sample('high', 81, 650),
      sample('medium', 70, 2000),
      sample('medium', 65, 2200),
      sample('low', 50, 3000),
      sample('low', 40, 3500),
    ]
    const result = evaluateCalibration(samples)
    expect(result.sufficient).toBe(true)
    expect(result.status).toBe('weak')
    expect(result.spearman!).toBeLessThan(0.2)
    expect(result.message).toContain('不展示分数')
    expect(result.message).toContain('连续两周')
  })

  it('空样本不抛错', () => {
    const result = evaluateCalibration([])
    expect(result.sampleCount).toBe(0)
    expect(result.groups).toEqual([])
    expect(result.spearman).toBeNull()
    expect(result.status).toBe('collect-more')
  })
})

describe('模板实测回算', () => {
  it('按 meta.templateId 统计：已用次数、有阅读的篇数、平均阅读与平均线索', () => {
    const projects = [
      makeProject('t1', { meta: { templateId: 'builtin-t4' } }),
      makeProject('t2', { meta: { templateId: 'builtin-t4' } }),
      makeProject('t3', { meta: { templateId: 'builtin-t4' } }), // 只用过，还没快照
      makeProject('t4', { meta: { templateId: 'builtin-t5' } }),
      makeProject('t5', { meta: {} }), // 没用模板，不参与
    ]
    const snapshots = [
      snap('s1', 't1', 'zhihu', 100, 1000),
      snap('s2', 't1', 'zhihu', 200, 1500), // 最新覆盖旧的
      snap('s3', 't1', 'weixin', 200, 500),
      snap('s4', 't2', 'zhihu', 100, 2500),
      snap('s5', 't4', 'zhihu', 100, 900),
    ]
    const leads = [lead('l1', 't1'), lead('l2', 't2'), lead('l3', 't2'), lead('l4', 't2')]
    const stats = computeTemplateStats(projects, snapshots, leads)
    expect(stats['builtin-t4']).toEqual({ uses: 3, published: 2, avgViews: 2250, avgLeads: 2 })
    expect(stats['builtin-t5']).toEqual({ uses: 1, published: 1, avgViews: 900, avgLeads: 0 })
    expect(stats['builtin-t1']).toBeUndefined()
  })

  it('空输入返回空对象', () => {
    expect(computeTemplateStats([], [])).toEqual({})
  })
})

describe('潜力自检 · 账号历史数据源（buildPotentialHistory）', () => {
  it('每个（项目 × 平台）取最新快照，线索按项目归集；空草稿不进历史', () => {
    const projects = [
      makeProject('a', { tags: ['AI'], meta: { templateId: 'builtin-t4' } }),
      makeProject('b', { status: 'draft', master: { markdown: '' } }),
      makeProject('c', { title: '只有线索的项目' }),
    ]
    const snapshots = [
      snap('s1', 'a', 'zhihu', 100, 800, { likes: 5 }),
      snap('s2', 'a', 'zhihu', 300, 1200, { likes: 12, comments: 3 }),
      snap('s3', 'a', 'weixin', 200, 600),
    ]
    const leads = [lead('l1', 'a'), lead('l2', 'c')]
    const history = buildPotentialHistory(projects, snapshots, leads)
    expect(history).toHaveLength(3)
    const zhihu = history.find(item => item.platform === 'zhihu' && item.title === '文章 a')!
    expect(zhihu.views).toBe(1200)
    expect(zhihu.interactions).toBe(15)
    expect(zhihu.leads).toBe(1)
    expect(zhihu.templateId).toBe('builtin-t4')
    expect(zhihu.tags).toEqual(['AI'])
    const weixin = history.find(item => item.platform === 'weixin')!
    expect(weixin.views).toBe(600)
    const leadOnly = history.find(item => item.title === '只有线索的项目')!
    expect(leadOnly.platform).toBeUndefined()
    expect(leadOnly.leads).toBe(1)
    expect(history.some(item => item.title === '文章 b')).toBe(false)
  })
})
