import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDbForTests } from '../src/lib/db/db'
import { listUsage } from '../src/lib/usage/ledger'
import { MODEL_LIBRARY_CACHE_KEY, runAITask } from '../src/background/ai-service'

afterAll(async () => {
  await deleteDbForTests()
})

beforeEach(async () => {
  await deleteDbForTests()
  await chrome.storage.local.remove(['aiSettings', 'remoteAiDefaults', MODEL_LIBRARY_CACHE_KEY])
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
      model: 'deepseek-v4-pro',
      promptTokens: 120,
      completionTokens: 18,
      totalTokens: 138,
      projectId: 'proj-1',
      priceKnown: true,
      costEstimated: true,
    })
    expect(calls[0].cost).toBeGreaterThan(0)
  })

  it('档位决定默认模型：省算力用 flash、高质量用 GPT 最新版', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"titles":["A"]}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
        { status: 200 }
      )
    )
    vi.stubGlobal('fetch', fetchMock)
    await chrome.storage.local.set({
      aiSettings: { enabled: true, apiKey: 'sk-test', modelTier: 'economy' },
    })
    await runAITask({ type: 'title', title: 'x', platform: '知乎' })
    let calls = await listUsage()
    expect(calls[0].model).toBe('deepseek-v4.1-flash')

    await chrome.storage.local.set({
      aiSettings: { enabled: true, apiKey: 'sk-test', modelTier: 'quality' },
    })
    await runAITask({ type: 'title', title: 'x', platform: '知乎' })
    calls = await listUsage()
    // 按时间倒序：最新一条是高质量档
    expect(calls.some(call => call.model === 'gpt-6.3-astra')).toBe(true)
  })

  it('拉到模型库后，档位默认从在架列表里挑最新款', async () => {
    await chrome.storage.local.set({
      aiSettings: { enabled: true, apiKey: 'sk-test', modelTier: 'quality' },
      [MODEL_LIBRARY_CACHE_KEY]: {
        chat: ['gpt-6.3-astra', 'gpt-6.4-sol', 'gpt-6.4-mini'],
        image: ['gpt-image-2.6-sunburst'],
        fetchedAt: Date.now(),
      },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"titles":["A"]}' } }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
          { status: 200 }
        )
      )
    )
    await runAITask({ type: 'title', title: 'x', platform: '知乎' })
    const calls = await listUsage()
    expect(calls[0].model).toBe('gpt-6.4-sol')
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

  it('分功能模型优先于全局手动模型与档位：只给「找选题」换模型也能生效', async () => {
    await chrome.storage.local.set({
      aiSettings: {
        enabled: true,
        apiKey: 'sk-test',
        modelTier: 'balanced',
        manualModel: 'deepseek-chat',
        taskModels: { topics: 'deepseek-v4.1-flash' },
      },
    })
    const models: string[] = []
    const prompts: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { model: string; messages: Array<{ content: string }> }
        models.push(body.model)
        prompts.push(body.messages.map(m => m.content).join('\n'))
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"ideas":[{"title":"选题 A","angle":"角度 A"}]}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          }),
          { status: 200 }
        )
      })
    )
    const response = await runAITask({
      type: 'viralTopics',
      hotTitles: ['[微博] 热点一条'],
      topicSeed: 'AI 内容工作台',
    })
    expect(response.ok).toBe(true)
    expect(models[0]).toBe('deepseek-v4.1-flash')
    expect(prompts[0]).toContain('AI 内容工作台')
    // 同一份设置下短任务仍走全局手动模型，互不影响
    await runAITask({ type: 'title', title: 'x', platform: '知乎' })
    expect(models[1]).toBe('deepseek-chat')
  })

  it('AI 未开启时不产生账本记录', async () => {
    await chrome.storage.local.set({ aiSettings: { enabled: false, apiKey: 'sk-test' } })
    const response = await runAITask({ type: 'title', title: 'x', platform: '知乎' })
    expect(response.ok).toBe(false)
    expect(await listUsage()).toEqual([])
  })
})
