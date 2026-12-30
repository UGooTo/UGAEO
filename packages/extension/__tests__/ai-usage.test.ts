import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDbForTests } from '../src/lib/db/db'
import { listUsage } from '../src/lib/usage/ledger'
import { runAITask } from '../src/background/ai-service'

afterAll(async () => {
  await deleteDbForTests()
})

beforeEach(async () => {
  await deleteDbForTests()
  await chrome.storage.local.remove(['aiSettings', 'remoteAiDefaults'])
  await chrome.storage.local.set({
    aiSettings: { enabled: true, apiKey: 'sk-test', baseUrl: 'https://api.ugooto-ai.com/v1', model: 'gpt-4o-mini', modelTier: 'balanced' },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AI 任务算力记账（M6）', () => {
  it('标题任务按路由用轻模型，调用成功后写一条 usageLedger 并带项目归属', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"titles":["鱼骨 AEO 怎么帮企业获客"]}' } }],
          usage: { prompt_tokens: 120, completion_tokens: 18, total_tokens: 138 },
        }),
        { status: 200 }
      )
    )
    vi.stubGlobal('fetch', fetchMock)

    const response = await runAITask({ type: 'title', title: '鱼骨 AEO 获客', platform: '知乎', projectId: 'proj-1' })
    expect(response.error).toBeUndefined()
    expect(response.ok).toBe(true)
    expect(response.data).toEqual(['鱼骨 AEO 怎么帮企业获客'])

    const calls = await listUsage()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      taskType: 'title',
      model: 'gpt-4o-mini',
      promptTokens: 120,
      completionTokens: 18,
      totalTokens: 138,
      projectId: 'proj-1',
      priceKnown: true,
      costEstimated: true,
    })
    expect(calls[0].cost).toBeGreaterThan(0)
  })

  it('高级手动模型优先于自动路由', async () => {
    await chrome.storage.local.set({
      aiSettings: { enabled: true, apiKey: 'sk-test', model: 'gpt-4o-mini', modelTier: 'economy', manualModel: 'deepseek-chat' },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: '{"tags":["获客"]}' } }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }),
          { status: 200 }
        )
      )
    )
    await runAITask({ type: 'tags', content: '正文', platform: '知乎' })
    const calls = await listUsage()
    expect(calls[0].model).toBe('deepseek-chat')
  })

  it('AI 未开启时不产生账本记录', async () => {
    await chrome.storage.local.set({ aiSettings: { enabled: false, apiKey: 'sk-test' } })
    const response = await runAITask({ type: 'title', title: 'x', platform: '知乎' })
    expect(response.ok).toBe(false)
    expect(await listUsage()).toEqual([])
  })
})
