import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProject } from '@ugaeo/core'
import { deleteDbForTests } from '../src/lib/db/db'
import { saveProject } from '../src/lib/content/project-service'
import { saveJob } from '../src/lib/db/jobs'
import { listSnapshots } from '../src/lib/db/metrics'
import { collectTargets, shouldCollect, syncAllMetricsV2 } from '../src/lib/attribution/collector'
import { matchProbeMetrics, parseMetricText } from '../src/lib/attribution/probes'

beforeEach(async () => {
  await deleteDbForTests()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('A 层指标采集', () => {
  it('只从成功、非草稿、有链接的发布结果里取目标并去重', () => {
    const targets = collectTargets(
      [
        {
          id: 'j1', projectId: 'p1', syncId: 's1', kind: 'publish', platforms: ['zhihu', 'csdn'], status: 'completed',
          results: [
            { platform: 'zhihu', success: true, draftOnly: false, postUrl: 'https://zhuanlan.zhihu.com/p/1', timestamp: 1 },
            { platform: 'csdn', success: true, draftOnly: true, postUrl: 'https://blog.csdn.net/x/article/details/1', timestamp: 1 },
            { platform: 'juejin', success: false, error: 'x', timestamp: 1 },
          ],
        },
        {
          id: 'j2', projectId: 'p1', syncId: 's2', kind: 'publish', platforms: ['zhihu'], status: 'completed',
          results: [{ platform: 'zhihu', success: true, draftOnly: false, postUrl: 'https://zhuanlan.zhihu.com/p/1', timestamp: 2 }],
        },
      ],
      new Map([['p1', '标题']])
    )
    expect(targets).toEqual([{ projectId: 'p1', platform: 'zhihu', postUrl: 'https://zhuanlan.zhihu.com/p/1', title: '标题' }])
  })

  it('20 小时内已自动采集过的目标，非强制时跳过', () => {
    const now = 1_000_000_000
    const snaps = [{ id: 's', projectId: 'p1', platform: 'zhihu', at: now - 3600_000, source: 'api' as const }]
    expect(shouldCollect(snaps, 'p1', 'zhihu', now, false)).toBe(false)
    expect(shouldCollect(snaps, 'p1', 'zhihu', now, true)).toBe(true)
    expect(shouldCollect(snaps, 'p1', 'csdn', now, false)).toBe(true)
    expect(shouldCollect(snaps, 'p1', 'zhihu', now + 24 * 3600_000, false)).toBe(true)
  })

  it('知乎公开接口取数后写入 api 快照', async () => {
    const project = createProject({ type: 'article', title: '知乎文章' })
    await saveProject(project)
    await saveJob({
      id: 'job-1', projectId: project.id, syncId: 's1', kind: 'publish', platforms: ['zhihu'], status: 'completed', startedAt: 1,
      results: [{ platform: 'zhihu', success: true, draftOnly: false, postUrl: 'https://zhuanlan.zhihu.com/p/123', timestamp: 1 }],
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ visit_count: 320, voteup_count: 12, comment_count: 3 }), { status: 200 })))

    const result = await syncAllMetricsV2({ force: true, now: 5000 })
    expect(result.updated).toBe(1)
    expect(result.failed).toEqual([])
    const snaps = await listSnapshots()
    expect(snaps).toHaveLength(1)
    expect(snaps[0]).toMatchObject({ projectId: project.id, platform: 'zhihu', source: 'api', views: 320, likes: 12, comments: 3 })
  })

  it('不支持的平台计入 skipped，接口失败记录 failed 不抛异常', async () => {
    const project = createProject({ type: 'article', title: '头条文章' })
    await saveProject(project)
    await saveJob({
      id: 'job-2', projectId: project.id, syncId: 's2', kind: 'publish', platforms: ['toutiao', 'zhihu'], status: 'completed', startedAt: 1,
      results: [
        { platform: 'toutiao', success: true, draftOnly: false, postUrl: 'https://www.toutiao.com/article/1/', timestamp: 1 },
        { platform: 'zhihu', success: true, draftOnly: false, postUrl: 'https://zhuanlan.zhihu.com/p/9', timestamp: 1 },
      ],
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad', { status: 500 })))
    const result = await syncAllMetricsV2({ force: true, now: 6000 })
    expect(result.updated).toBe(0)
    expect(result.skipped).toBe(1)
    expect(result.failed).toHaveLength(1)
    expect(result.failed[0].reason).toContain('HTTP 500')
  })
})

describe('B 层页面读数解析', () => {
  it('解析带单位与逗号的数字', () => {
    expect(parseMetricText('1.2万')).toBe(12000)
    expect(parseMetricText('3,456')).toBe(3456)
    expect(parseMetricText('12.3w')).toBe(123000)
    expect(parseMetricText('播放 88')).toBe(88)
    expect(parseMetricText('暂无')).toBeUndefined()
    expect(parseMetricText(undefined)).toBeUndefined()
  })

  it('按标题优先精确匹配，其次包含；没有匹配返回 null', () => {
    const rows = [
      { title: '鱼骨 AEO 内容获客指南', fields: { views: '1.2万', likes: '88' } },
      { title: '另一篇', fields: { views: '10' } },
    ]
    expect(matchProbeMetrics(rows, '鱼骨 AEO 内容获客指南')).toEqual({ views: 12000, likes: 88 })
    expect(matchProbeMetrics(rows, '鱼骨 AEO 内容获客')).toEqual({ views: 12000, likes: 88 })
    expect(matchProbeMetrics(rows, '完全不相关的标题')).toBeNull()
    expect(matchProbeMetrics(rows, '')).toBeNull()
  })
})
