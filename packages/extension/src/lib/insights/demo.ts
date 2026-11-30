/**
 * 示例数据
 *
 * 还没有真实发布记录时，效果页是一张空表，看不出图表长什么样。
 * 这里造一组带增长趋势的数据，只在用户主动点「载入示例」时写入，
 * 全部带 `demo: true`，随时可一键清空。
 */
import type { ContentRecord, Inquiry } from '@ugaeo/core'

const DAY = 86400000
const now = Date.now()

interface Seed {
  id: string
  title: string
  topic: string
  ageDays: number
  platforms: Array<{ platform: string; base: number; growth: number }>
}

const SEEDS: Seed[] = [
  {
    id: 'demo_aeo_intro',
    title: 'AEO 是什么：让内容被 AI 搜索选中',
    topic: 'AEO 入门',
    ageDays: 12,
    platforms: [
      { platform: 'juejin', base: 260, growth: 190 },
      { platform: 'csdn', base: 180, growth: 120 },
      { platform: 'zhihu', base: 90, growth: 70 },
    ],
  },
  {
    id: 'demo_multiplatform',
    title: '多平台分发避坑清单：31 个平台里哪些值得发',
    topic: '分发策略',
    ageDays: 7,
    platforms: [
      { platform: 'juejin', base: 120, growth: 210 },
      { platform: 'csdn', base: 340, growth: 150 },
      { platform: 'toutiao', base: 60, growth: 90 },
    ],
  },
  {
    id: 'demo_ai_search',
    title: 'AI 搜索时代的标题怎么写',
    topic: '标题优化',
    ageDays: 2,
    platforms: [
      { platform: 'juejin', base: 80, growth: 160 },
      { platform: 'zhihu', base: 40, growth: 60 },
    ],
  },
]

function buildRecord(seed: Seed): ContentRecord {
  const createdAt = now - seed.ageDays * DAY
  const latest: ContentRecord['latest'] = {}
  const trend: ContentRecord['trend'] = {}

  for (const p of seed.platforms) {
    const points = Math.min(seed.ageDays + 1, 10)
    const series = Array.from({ length: points }, (_, i) => {
      const ratio = points === 1 ? 1 : i / (points - 1)
      const views = Math.round(p.base + p.growth * ratio * ratio)
      return {
        at: createdAt + (seed.ageDays * DAY * i) / Math.max(points - 1, 1),
        views,
        likes: Math.round(views * 0.035),
        comments: Math.round(views * 0.006),
        collects: Math.round(views * 0.012),
        shares: Math.round(views * 0.004),
        source: 'api' as const,
      }
    })
    trend[p.platform] = series
    latest[p.platform] = series[series.length - 1]
  }

  return {
    contentId: seed.id,
    title: seed.title,
    topic: seed.topic,
    createdAt,
    targets: seed.platforms.map(p => ({
      contentId: seed.id,
      platform: p.platform,
      postUrl: `https://example.com/${p.platform}/${seed.id}`,
      urlKind: 'published' as const,
      publishedAt: createdAt,
    })),
    latest,
    trend,
    demo: true,
  }
}

export function buildDemoPerf(): Record<string, ContentRecord> {
  const map: Record<string, ContentRecord> = {}
  for (const seed of SEEDS) map[seed.id] = buildRecord(seed)
  return map
}

export function buildDemoInquiries(): Inquiry[] {
  return [
    { id: 'demo_iq_1', contentId: 'demo_aeo_intro', platform: 'juejin', channel: 'dm', text: '想问下 AEO 落地怎么报价', at: now - 5 * DAY, stage: 'won', amount: 4800 },
    { id: 'demo_iq_2', contentId: 'demo_multiplatform', platform: 'csdn', channel: 'form', text: '求一份分发清单', at: now - 3 * DAY, stage: 'contacted' },
    { id: 'demo_iq_3', contentId: 'demo_aeo_intro', platform: 'zhihu', channel: 'comment', text: '能帮忙看一下我们的站吗', at: now - 2 * DAY, stage: 'contacted' },
    { id: 'demo_iq_4', contentId: 'demo_ai_search', platform: 'juejin', channel: 'wechat', text: '标题工具怎么用', at: now - DAY, stage: 'new' },
    { id: 'demo_iq_5', contentId: 'demo_multiplatform', platform: 'csdn', channel: 'dm', text: '企业版支持几人', at: now - 6 * DAY, stage: 'lost' },
  ]
}
