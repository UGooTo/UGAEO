import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AI_MODELS,
  applyTier,
  complexityOfTask,
  describeRouting,
  resolveModel,
} from '../router'
import { DEFAULT_MODEL_PRICES, estimateCost, findModelPrice } from '../pricing'
import { isBudgetExceeded, summarizeUsage, type UsageRecord } from '../usage'
import { OpenAICompatibleClient } from '../client'

describe('模型路由', () => {
  it('任务复杂度映射：标题轻、成稿标准、长文/复盘重、生图与向量专用', () => {
    expect(complexityOfTask('title')).toBe('light')
    expect(complexityOfTask('leadExtract')).toBe('light')
    expect(complexityOfTask('draft')).toBe('standard')
    expect(complexityOfTask('illustrated')).toBe('deep')
    expect(complexityOfTask('weeklyReview')).toBe('deep')
    expect(complexityOfTask('image')).toBe('image')
    expect(complexityOfTask('embedding')).toBe('embedding')
    expect(complexityOfTask('unknown-task')).toBe('standard')
  })

  it('档位调节：economy 降档、quality 升档，生图/向量不动', () => {
    expect(applyTier('standard', 'economy')).toBe('light')
    expect(applyTier('deep', 'economy')).toBe('standard')
    expect(applyTier('light', 'quality')).toBe('deep')
    expect(applyTier('standard', 'quality')).toBe('deep')
    expect(applyTier('image', 'quality')).toBe('image')
    expect(applyTier('embedding', 'economy')).toBe('embedding')
  })

  it('解析模型：显式覆盖 > 手动模型 > 档位路由 > 远程默认', () => {
    expect(resolveModel({ taskType: 'title' })).toBe(DEFAULT_AI_MODELS.light)
    expect(resolveModel({ taskType: 'illustrated' })).toBe(DEFAULT_AI_MODELS.deep)
    expect(resolveModel({ taskType: 'title', tier: 'quality' })).toBe(DEFAULT_AI_MODELS.deep)
    expect(resolveModel({ taskType: 'draft', tier: 'economy' })).toBe(DEFAULT_AI_MODELS.light)
    expect(resolveModel({ taskType: 'title', override: 'my-model' })).toBe('my-model')
    expect(resolveModel({ taskType: 'title', defaults: { light: 'remote-light' } })).toBe('remote-light')
    expect(resolveModel({ taskType: 'draft', defaults: { light: 'remote-light' }, tier: 'economy' })).toBe('remote-light')
  })

  it('路由描述展示当前档位下各复杂度模型', () => {
    const balanced = describeRouting('balanced')
    expect(balanced.light).toBe(DEFAULT_AI_MODELS.light)
    expect(balanced.deep).toBe(DEFAULT_AI_MODELS.deep)
    const economy = describeRouting('economy')
    expect(economy.standard).toBe(DEFAULT_AI_MODELS.light)
    expect(economy.image).toBe(DEFAULT_AI_MODELS.image)
  })
})

describe('价格表与费用估算', () => {
  it('已知模型按百万 token 估算并始终标 estimated', () => {
    const result = estimateCost({ model: 'gpt-4o-mini', promptTokens: 1_000_000, completionTokens: 0 })
    expect(result.priceKnown).toBe(true)
    expect(result.estimated).toBe(true)
    expect(result.currency).toBe('CNY')
    expect(result.cost).toBeCloseTo(DEFAULT_MODEL_PRICES['gpt-4o-mini'].inputPerMillion, 4)
  })

  it('带日期后缀的模型按前缀匹配', () => {
    expect(findModelPrice('gpt-4o-mini-2024-07-18')?.inputPerMillion).toBe(DEFAULT_MODEL_PRICES['gpt-4o-mini'].inputPerMillion)
  })

  it('未知模型不给金额只标估算，远程价格可覆盖内置价', () => {
    const unknown = estimateCost({ model: 'no-such-model', promptTokens: 100, completionTokens: 100 })
    expect(unknown).toEqual({ estimated: true, priceKnown: false })
    const custom = estimateCost({
      model: 'my-model',
      promptTokens: 1_000_000,
      completionTokens: 1_000_000,
      prices: { 'my-model': { inputPerMillion: 2, outputPerMillion: 6, currency: 'CNY' } },
    })
    expect(custom.cost).toBe(8)
    const overridden = estimateCost({
      model: 'gpt-4o-mini',
      promptTokens: 1_000_000,
      completionTokens: 0,
      prices: { 'gpt-4o-mini': { inputPerMillion: 99, outputPerMillion: 0, currency: 'CNY' } },
    })
    expect(overridden.cost).toBe(99)
  })
})

describe('用量汇总', () => {
  const now = new Date(2026, 11, 31, 10).getTime()
  const records: UsageRecord[] = [
    { id: '1', at: now - 1000, taskType: 'illustrated', model: 'gpt-4o', promptTokens: 100, completionTokens: 50, totalTokens: 150, cost: 0.5, currency: 'CNY', costEstimated: true, priceKnown: true, source: 'official' },
    { id: '2', at: now - 2000, taskType: 'title', model: 'gpt-4o-mini', promptTokens: 10, completionTokens: 5, totalTokens: 15, cost: 0.01, currency: 'CNY', costEstimated: true, priceKnown: true, source: 'official' },
    { id: '3', at: now - 3000, taskType: 'title', model: 'unknown-model', promptTokens: 5, completionTokens: 5, totalTokens: 10, costEstimated: true, priceKnown: false, source: 'official' },
    { id: '4', at: now - 40 * 86400000, taskType: 'draft', model: 'gpt-4o', promptTokens: 999, completionTokens: 1, totalTokens: 1000, cost: 9, currency: 'CNY', costEstimated: true, priceKnown: true, source: 'official' },
  ]

  it('只汇总本月，按任务排序并统计未知价格调用', () => {
    const summary = summarizeUsage(records, now)
    expect(summary.monthTokens).toBe(175)
    expect(summary.monthCost).toBe(0.51)
    expect(summary.monthCalls).toBe(3)
    expect(summary.unknownPriceCalls).toBe(1)
    expect(summary.byTask[0]).toEqual({ taskType: 'illustrated', calls: 1, tokens: 150, cost: 0.5 })
    expect(summary.byTask.map(row => row.taskType)).toEqual(['illustrated', 'title'])
    expect(summary.recent[0].id).toBe('1')
  })

  it('预算提醒仅在设置阈值且达到时触发', () => {
    expect(isBudgetExceeded(0.51, 0)).toBe(false)
    expect(isBudgetExceeded(0.51, 1)).toBe(false)
    expect(isBudgetExceeded(0.51, 0.5)).toBe(true)
    expect(isBudgetExceeded(0, undefined)).toBe(false)
  })
})

describe('客户端用量解析', () => {
  it('chatWithUsage 解析 usage 并回调 onUsage，chat 仍只返回文本', async () => {
    const onUsage = vi.fn()
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'gpt-4o-mini', onUsage })
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '你好' } }],
          usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
        }),
        { status: 200 }
      )
    )
    vi.stubGlobal('fetch', fetchMock)
    const result = await client.chatWithUsage([{ role: 'user', content: 'hi' }])
    expect(result.text).toBe('你好')
    expect(result.usage).toMatchObject({ kind: 'chat', model: 'gpt-4o-mini', promptTokens: 12, completionTokens: 3, totalTokens: 15, estimated: false })
    expect(onUsage).toHaveBeenCalledWith(result.usage)
    const text = await client.chat([{ role: 'user', content: 'hi' }])
    expect(text).toBe('你好')
    vi.unstubAllGlobals()
  })

  it('响应缺 usage 时字段为 0 且 estimated=true', async () => {
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'm' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 })))
    const result = await client.chatWithUsage([{ role: 'user', content: 'hi' }])
    expect(result.usage).toMatchObject({ promptTokens: 0, completionTokens: 0, totalTokens: 0, estimated: true })
    vi.unstubAllGlobals()
  })

  it('生图返回 usage.images 并回调', async () => {
    const onUsage = vi.fn()
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'gpt-image-1', onUsage })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }] }), { status: 200 }))
    )
    const image = await client.generateImage('a cat', { n: 2 })
    expect(image.usage).toEqual({ images: 2 })
    expect(onUsage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'image', images: 2 }))
    vi.unstubAllGlobals()
  })
})
