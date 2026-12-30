import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getInstallId } from '../src/lib/account/install'
import { TELEMETRY_QUEUE_KEY } from '../src/lib/account/config'
import {
  flushTelemetry,
  sanitizeProps,
  trackEvent,
} from '../src/lib/account/telemetry'

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('installId', () => {
  it('首次生成并持久化，之后读回同一个值', async () => {
    const first = await getInstallId()
    expect(first.length).toBeGreaterThan(10)
    const second = await getInstallId()
    expect(second).toBe(first)
  })
})

describe('匿名统计事件', () => {
  it('只保留白名单 props，丢弃正文/密钥类字段', () => {
    expect(sanitizeProps({ tokens: 12, platform: 'zhihu', title: '标题', apiKey: 'sk-x', secret: 'a' })).toEqual({
      tokens: 12,
      platform: 'zhihu',
    })
    expect(sanitizeProps({})).toBeUndefined()
  })

  it('关闭统计后不写队列', async () => {
    await chrome.storage.local.set({ telemetryEnabled: false })
    await trackEvent('app_open')
    const stored = await chrome.storage.local.get(TELEMETRY_QUEUE_KEY)
    expect(stored[TELEMETRY_QUEUE_KEY]).toBeUndefined()
  })

  it('记录白名单事件，未知事件被忽略', async () => {
    await trackEvent('app_open', { version: '3.0.0' })
    await trackEvent('not_allowed_event', { x: 1 })
    await trackEvent('generate_succeeded', { type: 'article', tokens: 100, secret: 'x' })
    const stored = await chrome.storage.local.get(TELEMETRY_QUEUE_KEY)
    const queue = stored[TELEMETRY_QUEUE_KEY] as Array<{ name: string; props?: Record<string, unknown> }>
    expect(queue).toHaveLength(2)
    expect(queue[0].name).toBe('app_open')
    expect(queue[1].props).toEqual({ type: 'article', tokens: 100 })
  })

  it('发送成功清空队列，payload 不含敏感字段', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await trackEvent('publish_completed', { mode: 'publish', platform_count: 3 })
    const result = await flushTelemetry()
    expect(result.ok).toBe(true)
    expect(result.sent).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string)
    expect(body.appId).toBe('ugaeo-extension')
    expect(body.installId).toBe(await getInstallId())
    expect(body.events[0].name).toBe('publish_completed')
    expect(JSON.stringify(body)).not.toContain('apiKey')
    const stored = await chrome.storage.local.get(TELEMETRY_QUEUE_KEY)
    expect(stored[TELEMETRY_QUEUE_KEY]).toEqual([])
    vi.unstubAllGlobals()
  })

  it('发送失败保留队列等待下次', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('err', { status: 500 })))
    await trackEvent('app_open')
    const result = await flushTelemetry()
    expect(result.ok).toBe(false)
    const stored = await chrome.storage.local.get(TELEMETRY_QUEUE_KEY)
    expect((stored[TELEMETRY_QUEUE_KEY] as unknown[]).length).toBe(1)
    vi.unstubAllGlobals()
  })
})
