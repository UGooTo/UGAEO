/**
 * 热榜服务地址的运行时配置（v5.2.1，面向个人 / 企业 / 公司、开源、人数不确定）
 *
 * 锁四件事：
 * - 开源分发默认不写死任何人的 Worker 地址（默认空 = 直连 + 本机缓存）；
 * - 地址规整：只接受 https（本机调试允许 http://localhost），去结尾斜杠，拒绝带账号密码；
 * - 本机设置 > 构建默认值；清除本机设置回退默认；非法输入不覆盖旧值；
 * - HotService 每次抓取按运行时地址解析，不传 workerOrigin 时读本机设置。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  WORKER_ORIGIN_STORAGE_KEY,
  builtinWorkerOrigin,
  normalizeWorkerOrigin,
  probeWorkerOrigin,
  readEffectiveWorkerOrigin,
  readStoredWorkerOrigin,
  saveWorkerOrigin,
  type WorkerOriginStorage,
} from '../src/lib/hotlist/worker-origin'
import { createHotService, type FetchLikeResponse } from '../src/lib/hotlist/service'

const read = (path: string) => readFileSync(path, 'utf8')

function memoryStorage(initial?: string) {
  let value: string | undefined = initial
  const storage: WorkerOriginStorage = {
    async get() {
      return value
    },
    async set(next) {
      value = next === null ? undefined : next
    },
  }
  return { storage, peek: () => value }
}

function jsonResponse(body: unknown, status = 200): FetchLikeResponse {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

describe('Worker 地址规整', () => {
  it('空串 = 不走 Worker，返回空地址', () => {
    expect(normalizeWorkerOrigin('')).toEqual({ ok: true, origin: '' })
    expect(normalizeWorkerOrigin('   ')).toEqual({ ok: true, origin: '' })
  })

  it('https 地址保留并去掉结尾斜杠，允许带子路径', () => {
    expect(normalizeWorkerOrigin('https://hot.ugooto-ai.com/')).toEqual({ ok: true, origin: 'https://hot.ugooto-ai.com' })
    expect(normalizeWorkerOrigin(' https://ugaeo-hotlist.demo.workers.dev/// ')).toEqual({
      ok: true,
      origin: 'https://ugaeo-hotlist.demo.workers.dev',
    })
    expect(normalizeWorkerOrigin('https://example.com/hot-worker/')).toEqual({
      ok: true,
      origin: 'https://example.com/hot-worker',
    })
  })

  it('明文 http 只允许 localhost / 127.0.0.1（本机调试），其它域名拒绝', () => {
    expect(normalizeWorkerOrigin('http://127.0.0.1:8787/')).toEqual({ ok: true, origin: 'http://127.0.0.1:8787' })
    expect(normalizeWorkerOrigin('http://localhost:8788')).toEqual({ ok: true, origin: 'http://localhost:8788' })
    const publicHttp = normalizeWorkerOrigin('http://hot.example.com')
    expect(publicHttp.ok).toBe(false)
    if (!publicHttp.ok) expect(publicHttp.error).toContain('https://')
  })

  it('非法地址与带账号密码的地址拒绝', () => {
    expect(normalizeWorkerOrigin('not a url').ok).toBe(false)
    expect(normalizeWorkerOrigin('ftp://hot.example.com').ok).toBe(false)
    expect(normalizeWorkerOrigin('https://user:pass@hot.example.com').ok).toBe(false)
  })
})

describe('本机设置与构建默认值', () => {
  it('开源分发默认地址为空（直连 + 本机缓存）', () => {
    expect(builtinWorkerOrigin()).toBe('')
    expect(read('src/lib/hotlist/config.ts')).toContain("HOTLIST_WORKER_ORIGIN = ''")
  })

  it('没有本机设置时读到构建默认值', async () => {
    const { storage } = memoryStorage()
    expect(await readEffectiveWorkerOrigin(storage)).toBe(builtinWorkerOrigin())
    expect(await readStoredWorkerOrigin(storage)).toBeUndefined()
  })

  it('保存后本机设置优先，读回的是规整后的地址', async () => {
    const { storage, peek } = memoryStorage()
    const saved = await saveWorkerOrigin('https://my-worker.example.com/', storage)
    expect(saved).toEqual({ ok: true, origin: 'https://my-worker.example.com' })
    expect(peek()).toBe('https://my-worker.example.com')
    expect(await readEffectiveWorkerOrigin(storage)).toBe('https://my-worker.example.com')
    expect(await readStoredWorkerOrigin(storage)).toBe('https://my-worker.example.com')
  })

  it('保存空串 = 清除本机设置，回退构建默认值', async () => {
    const { storage, peek } = memoryStorage('https://my-worker.example.com')
    const saved = await saveWorkerOrigin('   ', storage)
    expect(saved).toEqual({ ok: true, origin: builtinWorkerOrigin() })
    expect(peek()).toBeUndefined()
    expect(await readEffectiveWorkerOrigin(storage)).toBe(builtinWorkerOrigin())
    expect(await readStoredWorkerOrigin(storage)).toBeUndefined()
  })

  it('非法输入返回错误且不覆盖已有设置', async () => {
    const { storage, peek } = memoryStorage('https://my-worker.example.com')
    const saved = await saveWorkerOrigin('http://insecure.example.com', storage)
    expect(saved.ok).toBe(false)
    if (!saved.ok) expect(saved.error).toContain('https://')
    expect(peek()).toBe('https://my-worker.example.com')
  })

  it('存储里是历史非法值时回退构建默认值', async () => {
    const { storage } = memoryStorage('javascript:alert(1)')
    expect(await readEffectiveWorkerOrigin(storage)).toBe(builtinWorkerOrigin())
    expect(await readStoredWorkerOrigin(storage)).toBeUndefined()
  })
})

describe('测试连接 probeWorkerOrigin', () => {
  it('热榜 Worker 返回 service=ugaeo-hotlist 时判定成功并带回能力字段', async () => {
    const calls: string[] = []
    const result = await probeWorkerOrigin('https://my-worker.example/', async input => {
      calls.push(input)
      return jsonResponse({ ok: true, service: 'ugaeo-hotlist', platforms: ['weibo', 'zhihu'], kv: true, edgeCache: true })
    })
    expect(calls).toEqual(['https://my-worker.example/health'])
    expect(result).toEqual({ ok: true, platforms: 2, kv: true, edgeCache: true })
  })

  it('对方不是热榜服务、HTTP 报错、空地址、网络异常都给出可读错误', async () => {
    const wrong = await probeWorkerOrigin('https://example.com', async () => jsonResponse({ ok: true, service: 'other' }))
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.error).toContain('不是热榜服务')

    const httpError = await probeWorkerOrigin('https://example.com', async () => jsonResponse({}, 500))
    expect(httpError.ok).toBe(false)
    if (!httpError.ok) expect(httpError.error).toContain('HTTP 500')

    const empty = await probeWorkerOrigin('')
    expect(empty.ok).toBe(false)
    if (!empty.ok) expect(empty.error).toContain('还没有填写地址')

    const network = await probeWorkerOrigin('https://example.com', async () => {
      throw new Error('网络不可达')
    })
    expect(network.ok).toBe(false)
    if (!network.ok) expect(network.error).toContain('网络不可达')

    const invalid = await probeWorkerOrigin('ftp://example.com', async () => jsonResponse({}))
    expect(invalid.ok).toBe(false)
  })
})

describe('HotService 按运行时地址抓取', () => {
  it('本机设置过 Worker 地址时优先走该地址（测试环境走 chrome.storage mock）', async () => {
    await (globalThis as unknown as { chrome: { storage: { local: { set: (items: Record<string, unknown>) => Promise<void> } } } }).chrome.storage.local.set({
      [WORKER_ORIGIN_STORAGE_KEY]: 'https://my-worker.example/',
    })
    const urls: string[] = []
    const service = createHotService({
      now: () => 1_000_000,
      cache: { get: async () => null, put: async () => undefined },
      ensureHeaderRules: async () => undefined,
      fetch: async input => {
        urls.push(input)
        return jsonResponse({
          ok: true,
          boards: {
            zhihu: {
              platform: 'zhihu',
              name: '知乎',
              items: [{ rank: 1, title: '来自自定义 Worker' }],
              fetchedAt: 999_000,
              source: 'zhihu-api',
            },
          },
        })
      },
    })
    const [board] = await service.fetchBoards(['zhihu'])
    expect(urls).toEqual(['https://my-worker.example/hot?platforms=zhihu'])
    expect(board.source).toBe('worker')
    expect(board.items[0].title).toBe('来自自定义 Worker')
  })

  it('没有配置 Worker 地址时直接走扩展直连，不请求任何 Worker', async () => {
    const urls: string[] = []
    const service = createHotService({
      now: () => 1_000_000,
      cache: { get: async () => null, put: async () => undefined },
      ensureHeaderRules: async () => undefined,
      fetch: async input => {
        urls.push(input)
        return jsonResponse({ data: [{ target: { title: '直连知乎热榜' }, detail_text: '100 万热度' }] })
      },
    })
    const [board] = await service.fetchBoards(['zhihu'])
    expect(urls[0]).toBe('https://api.zhihu.com/topstory/hot-list?limit=20')
    expect(board.source).toBe('direct')
    expect(board.items[0].title).toBe('直连知乎热榜')
  })
})

describe('热榜 Worker 公共实例加固（源码守卫）', () => {
  const worker = read('../../workers/hotlist/src/index.ts')

  it('Worker 使用边缘缓存 + KV 写入节流 + force 限流，/health 暴露能力', () => {
    expect(worker).toContain('caches')
    expect(worker).toContain('edgeCache')
    expect(worker).toContain('FORCE_MIN_INTERVAL_MS')
    expect(worker).toContain('LAST_GOOD_WRITE_INTERVAL_MS')
    expect(worker).toContain('forceIntervalSec')
    expect(worker).toContain('public, max-age=60')
    // 旧的「每次抓取都写 KV fresh」已改为仅边缘缓存不可用时才写
    expect(worker).toContain('if (!hasEdge) writes.push(kvPut(env, `hot:fresh:${platform}`')
  })

  it('设置页「平台维护」有热榜服务入口：测试连接、保存、恢复默认、显示当前生效地址', () => {
    const settings = read('src/console/pages/Settings.tsx')
    const panel = read('src/console/components/HotServiceSettings.tsx')
    expect(settings).toContain('HotServiceSettings')
    expect(panel).toContain('热榜服务（可选）')
    expect(panel).toContain('测试连接')
    expect(panel).toContain('恢复默认')
    expect(panel).toContain('本机直连')
    expect(panel).toContain('本机设置')
  })
})
