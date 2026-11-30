/**
 * 归因短链的配置与登记
 *
 * 重点：
 * 1. 没填令牌时一律视为「未就绪」，发布流程要能安全跳过；
 * 2. 登记请求带的头、body 字段必须与 Worker 契约一致；
 * 3. 请求失败不能抛到发布流程里（返回 failed 计数即可）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_ATTRIBUTION_SETTINGS,
  getAttributionSettings,
  isAttributionReady,
  saveAttributionSettings,
} from '../src/lib/attribution-settings'
import { pingAttribution, registerContentLinks } from '../src/lib/insights/register'
import { buildTrackingCode, type ContentRecord } from '@ugaeo/core'

const record: ContentRecord = {
  contentId: 'c1',
  title: '测试',
  createdAt: 1,
  targets: [
    { contentId: 'c1', platform: 'juejin', postUrl: 'https://juejin.cn/post/1', urlKind: 'published', publishedAt: 1 },
    { contentId: 'c1', platform: 'csdn', postUrl: 'https://blog.csdn.net/u/article/details/2', urlKind: 'published', publishedAt: 1 },
  ],
  latest: {},
  trend: {},
}

beforeEach(async () => {
  await chrome.storage.local.remove(['attributionSettings'])
  vi.restoreAllMocks()
})

describe('归因设置', () => {
  it('默认指向官方短链站点、未就绪（没令牌）', async () => {
    const s = await getAttributionSettings()
    expect(s.origin).toBe(DEFAULT_ATTRIBUTION_SETTINGS.origin)
    expect(s.enabled).toBe(true)
    expect(isAttributionReady(s)).toBe(false)
  })

  it('保存后能读回，并去掉结尾斜杠', async () => {
    await saveAttributionSettings({ origin: 'https://go.ugooto-ai.com///', token: 'tk' })
    const s = await getAttributionSettings()
    expect(s.origin).toBe('https://go.ugooto-ai.com')
    expect(s.token).toBe('tk')
    expect(isAttributionReady(s)).toBe(true)
  })

  it('关闭开关后即便有令牌也不算就绪', async () => {
    await saveAttributionSettings({ token: 'tk', enabled: false })
    expect(isAttributionReady(await getAttributionSettings())).toBe(false)
  })
})

describe('登记短链', () => {
  it('没令牌时跳过，不发请求', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const r = await registerContentLinks([record])
    expect(r.skipped).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('每个内容×平台各登记一次，带上令牌与落地页', async () => {
    await saveAttributionSettings({ token: 'tk', landingUrl: 'https://www.ugooto.cn/pricing' })
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      // 每次调用都要给新的 Response：Response body 只能读一次
      .mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))

    const r = await registerContentLinks([record])

    expect(r).toEqual({ registered: 2, failed: 0, skipped: false })
    expect(fetchSpy).toHaveBeenCalledTimes(2)

    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${DEFAULT_ATTRIBUTION_SETTINGS.origin}/link`)
    expect((init.headers as Record<string, string>)['x-ugaeo-token']).toBe('tk')

    const body = JSON.parse(String(init.body))
    expect(body.code).toBe(buildTrackingCode('c1', 'juejin'))
    expect(body.url).toBe('https://www.ugooto.cn/pricing')
    expect(body.platform).toBe('juejin')
    expect(body.contentId).toBe('c1')
  })

  it('接口报错只计入 failed，不抛异常', async () => {
    await saveAttributionSettings({ token: 'tk' })
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('nope', { status: 500 }))
    const r = await registerContentLinks([record])
    expect(r.registered).toBe(0)
    expect(r.failed).toBe(2)
  })

  it('网络异常也不抛到调用方', async () => {
    await saveAttributionSettings({ token: 'tk' })
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('boom'))
    const r = await registerContentLinks([record])
    expect(r.failed).toBe(2)
  })
})

describe('探活', () => {
  it('401 提示令牌不正确', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }))
    const r = await pingAttribution({
      origin: 'https://go.ugooto-ai.com',
      token: 'bad',
      landingUrl: 'https://www.ugooto.cn/',
      enabled: true,
    })
    expect(r.ok).toBe(false)
    expect(r.error).toContain('令牌')
  })

  it('缺令牌直接返回错误，不发请求', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    const r = await pingAttribution({
      origin: 'https://go.ugooto-ai.com',
      token: '',
      landingUrl: 'https://www.ugooto.cn/',
      enabled: true,
    })
    expect(r.ok).toBe(false)
    expect(spy).not.toHaveBeenCalled()
  })
})
