import { describe, expect, it } from 'vitest'
import {
  appendCallToAction,
  appendUtm,
  buildAttributionLink,
  buildTrackingCode,
} from '../attribution'
import {
  byPlatform,
  channelBreakdown,
  contentStats,
  formatCompact,
  funnel,
  rate,
  resolveInquiryContent,
  summarize,
  trendSeries,
} from '../aggregate'
import { buildReviewPrompt, parseNextActions } from '../review'
import type { ContentRecord, Inquiry } from '../types'

const DAY = 86400000
const T0 = new Date('2026-11-20T10:00:00+08:00').getTime()

function record(overrides: Partial<ContentRecord> = {}): ContentRecord {
  return {
    contentId: 'c1',
    title: 'AEO 怎么做',
    createdAt: T0,
    targets: [
      {
        contentId: 'c1',
        platform: 'juejin',
        postUrl: 'https://juejin.cn/post/1',
        urlKind: 'published',
        publishedAt: T0,
      },
      {
        contentId: 'c1',
        platform: 'csdn',
        postUrl: 'https://blog.csdn.net/u/article/details/1',
        urlKind: 'published',
        publishedAt: T0,
      },
      {
        contentId: 'c1',
        platform: 'zhihu',
        postUrl: 'https://zhuanlan.zhihu.com/p/1',
        urlKind: 'draft',
        publishedAt: T0,
      },
    ],
    latest: {
      juejin: { at: T0 + DAY, views: 800, likes: 30, comments: 5, collects: 10, shares: 5, source: 'api' },
      csdn: { at: T0 + DAY, views: 200, likes: 2, source: 'manual' },
    },
    trend: {
      juejin: [
        { at: T0, views: 100, likes: 1, source: 'api' },
        { at: T0 + DAY, views: 800, likes: 30, comments: 5, collects: 10, shares: 5, source: 'api' },
      ],
      csdn: [{ at: T0 + DAY, views: 200, likes: 2, source: 'manual' }],
    },
    ...overrides,
  }
}

describe('归因链接', () => {
  it('code 由内容与平台确定性生成，长度 6', () => {
    const a = buildTrackingCode('c1', 'juejin')
    expect(a).toHaveLength(6)
    expect(buildTrackingCode('c1', 'juejin')).toBe(a)
    expect(buildTrackingCode('c1', 'csdn')).not.toBe(a)
  })

  it('有后端时走短链', () => {
    const r = buildAttributionLink({
      origin: 'https://api.ugooto-ai.com/',
      targetUrl: 'https://a.com/x',
      code: 'abc123',
      platform: 'juejin',
      contentId: 'c1',
    })
    expect(r.short).toBe(true)
    expect(r.url).toBe('https://api.ugooto-ai.com/l/abc123')
  })

  it('后端未就绪时降级为 UTM 链接，仍然可用', () => {
    const r = buildAttributionLink({
      targetUrl: 'https://a.com/x',
      code: 'abc123',
      platform: 'juejin',
      contentId: 'c1',
    })
    expect(r.short).toBe(false)
    const url = new URL(r.url)
    expect(url.searchParams.get('utm_source')).toBe('juejin')
    expect(url.searchParams.get('utm_campaign')).toBe('c1')
  })

  it('非法目标地址不被破坏', () => {
    expect(appendUtm('not a url', 'juejin', 'c1')).toBe('not a url')
  })

  it('CTA 重复追加会去重', () => {
    const md = '# 标题\n\n正文'
    const once = appendCallToAction(md, '想要方案？[点这里](https://a.com)')
    expect(appendCallToAction(once, '想要方案？[点这里](https://a.com)')).toBe(once)
  })
})

describe('聚合', () => {
  it('汇总区分已发布与草稿，草稿不计入效果分母', () => {
    const kpi = summarize([record()], [])
    expect(kpi.contents).toBe(1)
    expect(kpi.targets).toBe(3)
    expect(kpi.published).toBe(2)
    expect(kpi.draft).toBe(1)
    expect(kpi.views).toBe(1000)
    // 掘金 30+5+10+5 = 50，CSDN 2
    expect(kpi.interactions).toBe(52)
    expect(kpi.bestPlatform).toBe('juejin')
  })

  it('分平台按阅读倒序', () => {
    const rows = byPlatform([record()], [])
    expect(rows.map(r => r.platform)).toEqual(['juejin', 'csdn', 'zhihu'])
    expect(rows[0].views).toBe(800)
  })

  it('询盘可按 contentId 与归因码反查', () => {
    const code = buildTrackingCode('c1', 'juejin')
    const recs = [record({
      targets: [{ ...record().targets[0], code }],
    })]
    const byCode: Inquiry = { id: 'i1', code, channel: 'dm', at: T0, stage: 'new' }
    const byId: Inquiry = { id: 'i2', contentId: 'c1', channel: 'form', at: T0, stage: 'new' }
    expect(resolveInquiryContent(byCode, recs)?.contentId).toBe('c1')
    expect(resolveInquiryContent(byId, recs)?.contentId).toBe('c1')
  })

  it('成交金额只统计 won', () => {
    const inquiries: Inquiry[] = [
      { id: 'a', contentId: 'c1', channel: 'form', at: T0, stage: 'won', amount: 3000 },
      { id: 'b', contentId: 'c1', channel: 'dm', at: T0, stage: 'contacted', amount: 9999 },
    ]
    const kpi = summarize([record()], inquiries)
    expect(kpi.won).toBe(1)
    expect(kpi.revenue).toBe(3000)
  })

  it('增速曲线取每天结束时的累计值，不重复累加', () => {
    const points = trendSeries([record()], [], 3, T0 + 2 * DAY + 3600000)
    expect(points).toHaveLength(3)
    // 最后一天：掘金 800 + CSDN 200
    expect(points[points.length - 1].views).toBe(1000)
    // 第一天只有 100
    expect(points[0].views).toBe(100)
  })

  it('漏斗与转化率', () => {
    const kpi = summarize([record()], [])
    const f = funnel(kpi)
    expect(f.map(x => x.label)).toEqual(['阅读', '互动', '询盘', '成交'])
    expect(rate(1, 0)).toBe(0)
    expect(rate(1, 4)).toBe(25)
  })

  it('内容榜按阅读排序并带询盘数', () => {
    const rows = contentStats([record()], [
      { id: 'i', contentId: 'c1', channel: 'dm', at: T0, stage: 'new' },
    ])
    expect(rows[0].views).toBe(1000)
    expect(rows[0].inquiries).toBe(1)
  })

  it('渠道分布按数量倒序', () => {
    const rows = channelBreakdown([
      { id: '1', channel: 'dm', at: T0, stage: 'new' },
      { id: '2', channel: 'dm', at: T0, stage: 'new' },
      { id: '3', channel: 'form', at: T0, stage: 'new' },
    ])
    expect(rows[0]).toEqual({ channel: 'dm', count: 2 })
  })

  it('紧凑数字', () => {
    expect(formatCompact(999)).toBe('999')
    expect(formatCompact(1200)).toBe('1.2k')
    expect(formatCompact(12345)).toBe('1.2w')
  })
})

describe('复盘提示词', () => {
  const input = {
    kpi: summarize([record()], []),
    platforms: byPlatform([record()], []),
    contents: contentStats([record()], []),
    channels: [],
    days: 14,
  }

  it('把关键数字写进提示词，并要求样本不足时直说', () => {
    const prompt = buildReviewPrompt(input)
    expect(prompt).toContain('juejin')
    expect(prompt).toContain('1000')
    expect(prompt).toContain('样本不足')
    expect(prompt).toContain('下一轮选题')
  })

  it('能抽出下一轮选题', () => {
    const md = '## 结论\n...\n\n## 下一轮选题\n- 选题：AEO 落地页怎么写\n- 选题：多平台分发避坑\n'
    expect(parseNextActions(md)).toEqual(['AEO 落地页怎么写', '多平台分发避坑'])
  })

  it('没有该小节时返回空数组', () => {
    expect(parseNextActions('## 结论\n没什么')).toEqual([])
  })
})
