import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AI_MODELS,
  EMBEDDING_MODEL,
  TIER_MODEL_DEFAULTS,
  applyTier,
  complexityOfTask,
  describeRouting,
  describeTier,
  pickTierModel,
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

  it('三档默认模型：省算力 flash、均衡 v4 pro、高质量 GPT 最新 + 生图', () => {
    expect(TIER_MODEL_DEFAULTS.economy).toEqual({ text: 'deepseek-v4.1-flash', image: 'doubao-seedream-5-5-261028' })
    expect(TIER_MODEL_DEFAULTS.balanced).toEqual({ text: 'deepseek-v4-pro', image: 'doubao-seedream-5-5-261028' })
    expect(TIER_MODEL_DEFAULTS.quality).toEqual({ text: 'gpt-6.3-astra', image: 'gpt-image-2.6-sunburst' })
    expect(DEFAULT_AI_MODELS).toEqual({
      light: 'deepseek-v4-pro',
      standard: 'deepseek-v4-pro',
      deep: 'deepseek-v4-pro',
      image: 'doubao-seedream-5-5-261028',
      embedding: EMBEDDING_MODEL,
    })
  })

  it('解析模型：手动模型（override）> 远程默认 > 档位默认', () => {
    // 默认档 = 均衡 → 文本/推理统一 deepseek-v4-pro，生图豆包 Seedream 5.5
    expect(resolveModel({ taskType: 'title' })).toBe('deepseek-v4-pro')
    expect(resolveModel({ taskType: 'draft' })).toBe('deepseek-v4-pro')
    expect(resolveModel({ taskType: 'illustrated' })).toBe('deepseek-v4-pro')
    expect(resolveModel({ taskType: 'draft', tier: 'balanced' })).toBe('deepseek-v4-pro')
    // 省算力 → deepseek-v4.1-flash
    expect(resolveModel({ taskType: 'title', tier: 'economy' })).toBe('deepseek-v4.1-flash')
    expect(resolveModel({ taskType: 'illustrated', tier: 'economy' })).toBe('deepseek-v4.1-flash')
    // 高质量 → GPT 最新版
    expect(resolveModel({ taskType: 'title', tier: 'quality' })).toBe('gpt-6.3-astra')
    expect(resolveModel({ taskType: 'weeklyReview', tier: 'quality' })).toBe('gpt-6.3-astra')
    // 生图：省算力 / 均衡用豆包 Seedream 5.5，高质量用 GPT 最新生图
    expect(resolveModel({ taskType: 'image', tier: 'economy' })).toBe('doubao-seedream-5-5-261028')
    expect(resolveModel({ taskType: 'image', tier: 'balanced' })).toBe('doubao-seedream-5-5-261028')
    expect(resolveModel({ taskType: 'image', tier: 'quality' })).toBe('gpt-image-2.6-sunburst')
    // 向量模型与档位无关
    expect(resolveModel({ taskType: 'embedding', tier: 'economy' })).toBe(EMBEDDING_MODEL)
    // 手动覆盖优先级最高
    expect(resolveModel({ taskType: 'title', override: 'my-model', tier: 'economy' })).toBe('my-model')
    // 老远程默认仍按复杂度覆盖
    expect(resolveModel({ taskType: 'title', defaults: { light: 'remote-light' } })).toBe('remote-light')
    expect(resolveModel({ taskType: 'draft', defaults: { light: 'remote-light' }, tier: 'economy' })).toBe('remote-light')
    expect(resolveModel({ taskType: 'image', defaults: { image: 'remote-image' } })).toBe('remote-image')
  })

  it('有模型库时按档位口径挑在架最新款，不写死旧版本', () => {
    const catalog = {
      chat: ['deepseek-v4.1-flash', 'deepseek-v4.1-flash-1214', 'deepseek-v4-pro', 'deepseek-v4-pro-0813', 'gpt-6.3-astra', 'gpt-6.4-sol', 'gpt-6.4-mini'],
      image: ['doubao-seedream-5-5-261028', 'gpt-image-2.6-sunburst', 'gpt-image-2.6-sunburst-c', 'gpt-image-2.7-flare'],
    }
    expect(pickTierModel('economy', 'text', catalog)).toBe('deepseek-v4.1-flash')
    expect(pickTierModel('balanced', 'text', catalog)).toBe('deepseek-v4-pro')
    expect(pickTierModel('quality', 'text', catalog)).toBe('gpt-6.4-sol')
    expect(pickTierModel('balanced', 'image', catalog)).toBe('doubao-seedream-5-5-261028')
    expect(pickTierModel('quality', 'image', catalog)).toBe('gpt-image-2.7-flare')
    expect(resolveModel({ taskType: 'draft', tier: 'quality', catalog })).toBe('gpt-6.4-sol')
    // 模型库为空时回退核定 ID
    expect(pickTierModel('quality', 'text', { chat: [], image: [] })).toBe('gpt-6.3-astra')
    expect(pickTierModel('balanced', 'image', null)).toBe('doubao-seedream-5-5-261028')
    // 模型库过期、没有目标系列时回退核定 ID，不把高质量悄悄降成旧模型
    expect(pickTierModel('balanced', 'text', { chat: ['gpt-4o', 'claude-sonnet-4-5'], image: [] })).toBe('deepseek-v4-pro')
    expect(pickTierModel('quality', 'text', { chat: ['gpt-4o-mini', 'gpt-4o'], image: [] })).toBe('gpt-6.3-astra')
  })

  it('路由描述展示当前档位下各复杂度模型', () => {
    const balanced = describeRouting('balanced')
    expect(balanced.light).toBe('deepseek-v4-pro')
    expect(balanced.standard).toBe('deepseek-v4-pro')
    expect(balanced.deep).toBe('deepseek-v4-pro')
    expect(balanced.image).toBe('doubao-seedream-5-5-261028')
    expect(balanced.embedding).toBe(EMBEDDING_MODEL)
    const economy = describeRouting('economy')
    expect(economy.standard).toBe('deepseek-v4.1-flash')
    expect(economy.image).toBe('doubao-seedream-5-5-261028')
    const quality = describeRouting('quality')
    expect(quality.deep).toBe('gpt-6.3-astra')
    expect(quality.image).toBe('gpt-image-2.6-sunburst')
    // 带模型库时展示实际会用的在架模型
    const withCatalog = describeRouting('quality', null, { chat: ['gpt-6.4-sol'], image: ['gpt-image-3-flare'] })
    expect(withCatalog.standard).toBe('gpt-6.4-sol')
    expect(withCatalog.image).toBe('gpt-image-3-flare')
    expect(describeTier('balanced')).toEqual({
      label: '均衡（推荐）',
      text: 'deepseek-v4-pro',
      image: 'doubao-seedream-5-5-261028',
    })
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
