import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDbForTests } from '../src/lib/db/db'
import { attachRecentUsageToProject, listUsage, recordUsage } from '../src/lib/usage/ledger'
import { fetchOfficialUsage, OFFICIAL_USAGE_CACHE_KEY } from '../src/lib/usage/official'

beforeEach(async () => {
  await deleteDbForTests()
  await chrome.storage.local.remove([OFFICIAL_USAGE_CACHE_KEY, 'aiSettings', 'remoteAiPrices'])
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('本地算力账本', () => {
  it('记录一次调用并按价格表估算费用，无项目时 projectId 为空', async () => {
    const record = await recordUsage({
      taskType: 'illustrated',
      model: 'gpt-4o-mini',
      promptTokens: 1000,
      completionTokens: 500,
      at: 1000,
    })
    expect(record.totalTokens).toBe(1500)
    expect(record.costEstimated).toBe(true)
    expect(record.priceKnown).toBe(true)
    expect(record.cost).toBeGreaterThan(0)
    expect(record.source).toBe('official')
    expect(record.projectId).toBeUndefined()
    expect(await listUsage()).toHaveLength(1)
  })

  it('未知模型只记 tokens 不给金额；生图按张记不估金额', async () => {
    const unknown = await recordUsage({ taskType: 'draft', model: 'mystery', promptTokens: 100, completionTokens: 50, at: 2000 })
    expect(unknown.cost).toBeUndefined()
    expect(unknown.priceKnown).toBe(false)
    const image = await recordUsage({ taskType: 'image', model: 'gpt-image-1', imageCount: 2, at: 3000 })
    expect(image.imageCount).toBe(2)
    expect(image.cost).toBeUndefined()
    expect(image.totalTokens).toBe(0)
  })

  it('远程价格表覆盖内置估算', async () => {
    await chrome.storage.local.set({
      remoteAiPrices: { 'gpt-4o-mini': { inputPerMillion: 100, outputPerMillion: 0, currency: 'CNY' } },
    })
    const record = await recordUsage({ taskType: 'title', model: 'gpt-4o-mini', promptTokens: 1_000_000, at: 4000 })
    expect(record.cost).toBe(100)
  })

  it('把生成后才创建的项目挂上刚产生的用量', async () => {
    await recordUsage({ taskType: 'illustrated', model: 'gpt-4o-mini', promptTokens: 10, completionTokens: 10, at: 1000 })
    await recordUsage({ taskType: 'title', model: 'gpt-4o-mini', promptTokens: 10, completionTokens: 10, at: 5000 })
    const attached = await attachRecentUsageToProject('proj-1', 2000)
    expect(attached).toBe(1)
    const list = await listUsage()
    expect(list.find(r => r.at === 5000)?.projectId).toBe('proj-1')
    expect(list.find(r => r.at === 1000)?.projectId).toBeUndefined()
  })
})

describe('官方用量接口', () => {
  it('404 时不报错并提示接口未启用', async () => {
    await chrome.storage.local.set({ aiSettings: { apiKey: 'sk-test' } })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })))
    const result = await fetchOfficialUsage({ now: 1000 })
    expect(result.ok).toBe(false)
    expect(result.status).toBe(404)
    expect(result.error).toContain('本机统计')
  })

  it('200 时解析并缓存 24 小时，force 才重新请求', async () => {
    await chrome.storage.local.set({ aiSettings: { apiKey: 'sk-test' } })
    const data = { quota: { used: 1000, remaining: 9000, unit: 'tokens' }, month: { used: 500, limit: 2000 } }
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(data), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const first = await fetchOfficialUsage({ now: 10_000 })
    expect(first.ok).toBe(true)
    expect(first.data?.quota?.remaining).toBe(9000)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const cached = await fetchOfficialUsage({ now: 10_000 + 3600_000 })
    expect(cached.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await fetchOfficialUsage({ force: true, now: 10_000 + 3600_000 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('没有 Key 时直接返回失败且不发请求', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const result = await fetchOfficialUsage({ now: 1000 })
    expect(result.ok).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
