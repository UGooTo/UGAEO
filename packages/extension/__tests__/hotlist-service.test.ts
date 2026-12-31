import { describe, expect, it } from 'vitest'
import type { HotBoard, HotPlatformId } from '@ugaeo/core'
import { createHotService, type FetchLikeResponse, type HotCachePort, type HotFetchLike } from '../src/lib/hotlist/service'

function json(body: unknown, status = 200): FetchLikeResponse {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function memoryCache(initial: HotBoard[] = []) {
  const store = new Map<string, HotBoard>(initial.map(board => [board.platform, board]))
  const cache: HotCachePort = {
    async get(platform) {
      return store.get(platform) || null
    },
    async put(board) {
      store.set(board.platform, board)
    },
  }
  return { cache, store }
}

const ZHIHU_FIXTURE = {
  data: [{ card_id: 'Q_9', target: { title: '知乎新问题' }, detail_text: '100 万热度' }],
}
// 60s v3 直接返回数组（v2 将于 2027-07-01 停服）
const WEIBO_60S_FIXTURE = [{ title: '微博备用热榜', hot_value_desc: '10 万', url: 'https://s.weibo.com/weibo?q=test' }]
const BILI_FIXTURE = { code: 0, data: { trending: { list: [{ keyword: 'B站热词', show_name: 'B站热搜第一', heat_score: 500000 }] } } }

describe('HotService 三层降级', () => {
  it('10 分钟内缓存直接返回，不触发网络请求', async () => {
    const now = 1_000_000
    const { cache } = memoryCache([
      {
        platform: 'zhihu',
        name: '知乎',
        items: [{ rank: 1, title: '缓存项' }],
        fetchedAt: now - 5 * 60 * 1000,
        source: 'direct',
      },
    ])
    let calls = 0
    const service = createHotService({
      now: () => now,
      cache,
      workerOrigin: '',
      ensureHeaderRules: async () => {},
      fetch: async () => {
        calls += 1
        return json({})
      },
    })
    const [board] = await service.fetchBoards(['zhihu'])
    expect(board.source).toBe('cache')
    expect(board.stale).toBe(false)
    expect(board.items[0].title).toBe('缓存项')
    expect(calls).toBe(0)
  })

  it('缓存过期走直连，成功写缓存', async () => {
    const now = 10_000_000
    const { cache, store } = memoryCache()
    const service = createHotService({
      now: () => now,
      cache,
      workerOrigin: '',
      ensureHeaderRules: async () => {},
      fetch: async url => {
        if (url.includes('api.zhihu.com/topstory/hot-list')) return json(ZHIHU_FIXTURE)
        throw new Error(`unexpected ${url}`)
      },
    })
    const [board] = await service.fetchBoards(['zhihu'])
    expect(board.source).toBe('direct')
    expect(board.items[0]).toMatchObject({ title: '知乎新问题', heat: '100 万热度' })
    expect(store.get('zhihu')?.items[0].title).toBe('知乎新问题')
    expect(store.get('zhihu')?.source).toBe('direct')
  })

  it('多源顺序回退：主源 500 → 60s v3 备用源成功', async () => {
    const { cache } = memoryCache()
    const calls: string[] = []
    const service = createHotService({
      now: () => 5_000_000,
      cache,
      workerOrigin: '',
      ensureHeaderRules: async () => {},
      fetch: async url => {
        calls.push(url)
        if (url.includes('weibo.com/ajax/side/hotSearch')) return json({ error: 'Forbidden' }, 500)
        if (url.includes('60s.viki.moe/v3/weibo')) return json(WEIBO_60S_FIXTURE)
        throw new Error(`unexpected ${url}`)
      },
    })
    const [board] = await service.fetchBoards(['weibo'])
    expect(calls).toHaveLength(2)
    expect(board.source).toBe('direct')
    expect(board.items[0]).toMatchObject({ title: '微博备用热榜', heat: '10 万' })
  })

  it('全部源失败：有旧缓存回 stale，无缓存返回空 + error', async () => {
    const now = 50_000_000
    const { cache } = memoryCache([
      {
        platform: 'weibo',
        name: '微博',
        items: [{ rank: 1, title: '两小时前的缓存' }],
        fetchedAt: now - 2 * 60 * 60 * 1000,
        source: 'direct',
      },
    ])
    const failingFetch: HotFetchLike = async () => json({ error: 'down' }, 500)
    const service = createHotService({
      now: () => now,
      cache,
      workerOrigin: '',
      ensureHeaderRules: async () => {},
      fetch: failingFetch,
    })
    const [weibo] = await service.fetchBoards(['weibo'])
    expect(weibo.stale).toBe(true)
    expect(weibo.source).toBe('cache')
    expect(weibo.items[0].title).toBe('两小时前的缓存')
    expect(weibo.error).toContain('500')

    const [bilibili] = await service.fetchBoards(['bilibili'])
    expect(bilibili.items).toEqual([])
    expect(bilibili.source).toBe('direct')
    expect(bilibili.error).toBeTruthy()
  })

  it('代理优先：Worker 命中时走 proxy，不触发直连', async () => {
    const now = 8_000_000
    const { cache, store } = memoryCache()
    const calls: string[] = []
    const service = createHotService({
      now: () => now,
      cache,
      workerOrigin: 'https://hot.example.test/',
      ensureHeaderRules: async () => {},
      fetch: async url => {
        calls.push(url)
        if (url.startsWith('https://hot.example.test/hot')) {
          return json({
            ok: true,
            boards: {
              zhihu: { name: '知乎', items: [{ rank: 1, title: 'Worker 聚合热榜', heat: '99 万' }], fetchedAt: now },
            },
          })
        }
        throw new Error(`direct should not be called: ${url}`)
      },
    })
    const [board] = await service.fetchBoards(['zhihu'])
    expect(board.source).toBe('worker')
    expect(board.items[0].title).toBe('Worker 聚合热榜')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('platforms=zhihu')
    expect(store.get('zhihu')?.source).toBe('worker')
  })

  it('代理失败熔断 5 分钟，期间后续请求直接走直连', async () => {
    let now = 20_000_000
    const { cache } = memoryCache()
    let proxyCalls = 0
    let directCalls = 0
    const service = createHotService({
      now: () => now,
      cache,
      workerOrigin: 'https://proxy.test',
      ensureHeaderRules: async () => {},
      fetch: async url => {
        if (url.startsWith('https://proxy.test/hot')) {
          proxyCalls += 1
          return json({ ok: false }, 502)
        }
        directCalls += 1
        if (url.includes('api.zhihu.com')) return json(ZHIHU_FIXTURE)
        if (url.includes('api.bilibili.com')) return json(BILI_FIXTURE)
        throw new Error(`unexpected ${url}`)
      },
    })

    const [zhihu] = await service.fetchBoards(['zhihu'], { force: true })
    expect(zhihu.source).toBe('direct')
    expect(zhihu.items[0].title).toBe('知乎新问题')
    expect(proxyCalls).toBe(1)

    now += 1000 // 熔断期内；换一个平台不会撞 force 节流
    const [bilibili] = await service.fetchBoards(['bilibili'], { force: true })
    expect(bilibili.source).toBe('direct')
    expect(bilibili.items[0].title).toBe('B站热搜第一')
    expect(proxyCalls).toBe(1)
    expect(directCalls).toBe(2)
  })

  it('force 刷新 60 秒节流：刚刷过再 force 直接用缓存', async () => {
    const now = 30_000_000
    const { cache } = memoryCache([
      {
        platform: 'zhihu',
        name: '知乎',
        items: [{ rank: 1, title: '过期缓存' }],
        fetchedAt: now - 30 * 60 * 1000,
        source: 'direct',
      },
    ])
    let calls = 0
    const service = createHotService({
      now: () => now,
      cache,
      workerOrigin: '',
      ensureHeaderRules: async () => {},
      fetch: async url => {
        calls += 1
        if (url.includes('api.zhihu.com')) return json(ZHIHU_FIXTURE)
        throw new Error(`unexpected ${url}`)
      },
    })
    const [first] = await service.fetchBoards(['zhihu'], { force: true })
    expect(first.source).toBe('direct')
    expect(calls).toBe(1)
    const [second] = await service.fetchBoards(['zhihu'], { force: true })
    expect(second.source).toBe('cache')
    expect(second.stale).toBe(false)
    expect(calls).toBe(1)
  })
})
