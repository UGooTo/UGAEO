import 'fake-indexeddb/auto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProject } from '@ugaeo/core'
import { deleteDbForTests } from '../src/lib/db/db'
import { saveProject } from '../src/lib/content/project-service'
import { saveSnapshot } from '../src/lib/db/metrics'
import { saveLead } from '../src/lib/db/leads'
import { listReviews } from '../src/lib/db/reviews'

vi.mock('../src/background/ai-service', () => ({
  runAITask: vi.fn(),
}))

import { runAITask } from '../src/background/ai-service'
import { generateWeeklyReview } from '../src/background/review-service'

afterAll(async () => {
  await deleteDbForTests()
})

beforeEach(async () => {
  await deleteDbForTests()
  vi.mocked(runAITask).mockReset()
})

describe('周复盘服务', () => {
  it('调用一次 AI 生成复盘并落库，动作带 id 且保留白名单类型', async () => {
    const project = createProject({ type: 'article', title: '鱼骨 AEO 获客指南' })
    await saveProject(project)
    await saveSnapshot({ id: 's1', projectId: project.id, platform: 'zhihu', at: 1000, source: 'api', views: 300 })
    await saveLead({
      id: 'l1', projectId: project.id, platform: 'zhihu', channel: 'comment', stage: 'qualified',
      attribution: { method: 'exact', confidence: 'high' }, createdAt: 2000, updatedAt: 2000,
    })
    vi.mocked(runAITask).mockResolvedValue({
      ok: true,
      data: {
        summary: '本周 1 条有效询盘来自知乎。',
        findings: ['知乎效果最好'],
        actions: [
          { type: 'create_next', title: '出第二版', reason: '询盘最多', projectId: project.id },
          { type: 'adjust_presets', title: '把知乎设为默认', reason: '表现最好' },
        ],
      },
    })

    const result = await generateWeeklyReview({ now: 10_000_000 })
    expect(result.ok).toBe(true)
    expect(result.review?.aiSummary).toContain('有效询盘')
    expect(result.review?.actions.map(a => a.type)).toEqual(['create_next', 'adjust_presets'])
    expect(result.review?.actions[0].id).toBe(`${result.review?.id}-a0`)
    expect(result.review?.kpi.qualified).toBe(1)
    expect(vi.mocked(runAITask).mock.calls[0][0]).toMatchObject({ type: 'weeklyReview' })
    expect(await listReviews()).toHaveLength(1)
  })

  it('数据没变时走缓存不重复调用 AI，force 才重新生成', async () => {
    const project = createProject({ type: 'article', title: '缓存测试' })
    await saveProject(project)
    vi.mocked(runAITask).mockResolvedValue({
      ok: true,
      data: { summary: 'ok', findings: [], actions: [] },
    })
    const now = 20_000_000
    const first = await generateWeeklyReview({ now })
    expect(first.ok).toBe(true)
    expect(first.cached).toBeFalsy()
    const second = await generateWeeklyReview({ now })
    expect(second.cached).toBe(true)
    expect(vi.mocked(runAITask)).toHaveBeenCalledTimes(1)
    const forced = await generateWeeklyReview({ now, force: true })
    expect(forced.ok).toBe(true)
    expect(vi.mocked(runAITask)).toHaveBeenCalledTimes(2)
    expect(await listReviews()).toHaveLength(2)
  })

  it('AI 失败时返回错误不落库', async () => {
    vi.mocked(runAITask).mockResolvedValue({ ok: false, error: 'AI 未配置' })
    const result = await generateWeeklyReview({ now: 30_000_000 })
    expect(result.ok).toBe(false)
    expect(result.error).toContain('AI 未配置')
    expect(await listReviews()).toHaveLength(0)
  })
})
