import { describe, expect, it } from 'vitest'
import type { ContentProject, MetricSnapshotRecord, PublishJob } from '@ugaeo/core'
import { buildPlatformData, greetingOf } from '../src/console/lib/dashboard'
import { formatHeat, parseHotItems } from '../src/console/lib/hotlist'

const NOW = new Date('2026-12-31T10:00:00+08:00').getTime()
const DAY = 24 * 60 * 60 * 1000

function project(id: string, title: string): ContentProject {
  return { id, title } as ContentProject
}

function snapshot(input: {
  projectId: string
  platform: string
  at: number
  views?: number
  likes?: number
  comments?: number
  collects?: number
  shares?: number
}): MetricSnapshotRecord {
  return {
    id: `snap-${input.projectId}-${input.platform}-${input.at}`,
    source: 'manual',
    ...input,
  }
}

function job(input: Partial<PublishJob> & { id: string; projectId: string; platform: string; at: number; success?: boolean; draftOnly?: boolean }): PublishJob {
  return {
    id: input.id,
    projectId: input.projectId,
    syncId: 'sync-1',
    kind: 'publish',
    platforms: [input.platform],
    status: input.success === false ? 'failed' : 'completed',
    startedAt: input.at,
    finishedAt: input.at,
    results: [
      {
        platform: input.platform,
        success: input.success ?? true,
        draftOnly: input.draftOnly ?? false,
        postUrl: 'https://example.com/post',
      },
    ],
    ...input,
  } as PublishJob
}

describe('总控台 · 平台创作数据', () => {
  const projects = [project('p1', '鱼骨头API短推'), project('p2', '普通人的AI提效')]
  const snapshots = [
    snapshot({ projectId: 'p1', platform: 'zhihu', at: NOW - 10 * DAY, views: 100 }),
    snapshot({ projectId: 'p1', platform: 'zhihu', at: NOW - 1 * DAY, views: 160, likes: 4 }),
    snapshot({ projectId: 'p1', platform: 'juejin', at: NOW - 1 * DAY, views: 50, comments: 1 }),
    snapshot({ projectId: 'p2', platform: 'zhihu', at: NOW - 2 * DAY, views: 40, likes: 3, comments: 2 }),
    snapshot({ projectId: 'p2', platform: 'zhihu', at: NOW - 1 * DAY, views: 40, likes: 3, comments: 2 }),
  ]
  const jobs = [
    job({ id: 'j1', projectId: 'p1', platform: 'zhihu', at: NOW - 2 * DAY }),
    job({ id: 'j2', projectId: 'p2', platform: 'zhihu', at: NOW - 1 * DAY, draftOnly: true }),
    job({ id: 'j3', projectId: 'p1', platform: 'juejin', at: NOW - 3 * DAY, success: false }),
  ]
  const rows = buildPlatformData({ projects, snapshots, jobs, now: NOW })

  it('每个（项目 × 平台）只取最新一条快照累加', () => {
    const zhihu = rows.find(row => row.platform === 'zhihu')
    expect(zhihu).toMatchObject({ contents: 2, views: 200, interactions: 9 })
  })

  it('近 7 日变化只统计有 7 天前快照的项目', () => {
    expect(rows.find(row => row.platform === 'zhihu')?.delta7d).toBe(60)
    expect(rows.find(row => row.platform === 'juejin')?.delta7d).toBeNull()
  })

  it('最新发布忽略失败与仅存草稿的任务', () => {
    const zhihu = rows.find(row => row.platform === 'zhihu')
    expect(zhihu?.latestTitle).toBe('鱼骨头API短推')
    expect(zhihu?.latestAt).toBe(NOW - 2 * DAY)
    // juejin 只有失败任务，退回最新快照时间与项目标题
    const juejin = rows.find(row => row.platform === 'juejin')
    expect(juejin?.latestTitle).toBe('鱼骨头API短推')
    expect(juejin?.latestAt).toBe(NOW - 1 * DAY)
  })

  it('按阅读从高到低排序', () => {
    expect(rows.map(row => row.platform)).toEqual(['zhihu', 'juejin'])
  })

  it('没有数据时返回空数组', () => {
    expect(buildPlatformData({ projects: [], snapshots: [], jobs: [], now: NOW })).toEqual([])
  })
})

describe('总控台 · 问候语', () => {
  it('按小时切换', () => {
    expect(greetingOf(23)).toBe('夜深了')
    expect(greetingOf(3)).toBe('夜深了')
    expect(greetingOf(7)).toBe('早上好')
    expect(greetingOf(10)).toBe('上午好')
    expect(greetingOf(12)).toBe('中午好')
    expect(greetingOf(15)).toBe('下午好')
    expect(greetingOf(20)).toBe('晚上好')
  })
})

describe('今日热点 · 解析与热度格式化', () => {
  it('格式化为万 / 亿', () => {
    expect(formatHeat(117607)).toBe('11.8万')
    expect(formatHeat(590000)).toBe('59万')
    expect(formatHeat(100000000)).toBe('1亿')
    expect(formatHeat(9876)).toBe('9876')
    expect(formatHeat(0)).toBeUndefined()
    expect(formatHeat('abc')).toBeUndefined()
  })

  it('兼容 hot_value_desc 与 hot_value 两种字段，跳过空标题并重排 rank', () => {
    const items = parseHotItems([
      { title: '广东男子在漠河零下36℃室外过夜', hot_value_desc: '420 万热度', link: 'https://example.com/1' },
      { title: '', hot_value: 100 },
      { title: '总台央视跨年晚会来了', hot_value: 11654383 },
      null,
    ])
    expect(items).toEqual([
      { rank: 1, title: '广东男子在漠河零下36℃室外过夜', heat: '420 万热度', url: 'https://example.com/1' },
      { rank: 2, title: '总台央视跨年晚会来了', heat: '1165.4万' },
    ])
  })

  it('按 limit 截断，非数组返回空', () => {
    const raw = Array.from({ length: 20 }, (_, i) => ({ title: `条目${i + 1}`, hot_value: 1000 - i }))
    expect(parseHotItems(raw)).toHaveLength(15)
    expect(parseHotItems(raw, 3)).toHaveLength(3)
    expect(parseHotItems({ data: raw })).toEqual([])
  })
})
