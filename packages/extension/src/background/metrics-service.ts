/**
 * 平台指标采集
 *
 * 只收「公开可读」的接口，不模拟登录、不爬作者后台：
 * 这样用户没有登录、或者平台改版，最坏结果是某次取数为空（界面标「待手填」），
 * 而不是把账号置于风险里。需要 Cookie 的平台一律归到 manual。
 *
 * 目前覆盖：CSDN / 掘金 / 知乎（文章页接口）。
 * 微信、头条、小红书等需要创作者后台的，等有测试账号再逐个补。
 */
import type { MetricsSnapshot } from '@ugaeo/core'
import { loadPerf, upsertSnapshot } from '../lib/insights/storage'
import { createLogger } from '../lib/logger'

const logger = createLogger('Metrics')

const TIMEOUT = 8000

type Partial_ = Partial<Pick<MetricsSnapshot, 'views' | 'likes' | 'comments' | 'collects' | 'shares'>>

async function getJson(url: string, init?: RequestInit): Promise<any> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT)
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        ...(init?.headers || {}),
      },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

/** https://blog.csdn.net/<user>/article/details/<id> */
async function fetchCsdn(postUrl: string): Promise<Partial_ | null> {
  const m = /blog\.csdn\.net\/([^/]+)\/article\/details\/(\d+)/.exec(postUrl)
  if (!m) return null
  const [, user, articleId] = m
  const list = await getJson(
    `https://blog.csdn.net/community/home-api/v1/get-business-list?page=1&size=50&businessType=blog&noMore=false&username=${encodeURIComponent(user)}`,
  )
  const items: any[] = list?.data?.list || []
  const hit = items.find(item => String(item.articleId) === articleId)
  if (!hit) return null
  return {
    views: hit.viewCount ?? hit.readCount,
    likes: hit.diggCount,
    comments: hit.commentCount,
    collects: hit.collectCount,
  }
}

/** https://juejin.cn/post/<id> */
async function fetchJuejin(postUrl: string): Promise<Partial_ | null> {
  const m = /juejin\.cn\/post\/(\d+)/.exec(postUrl)
  if (!m) return null
  const data = await getJson('https://api.juejin.cn/content_api/v1/article/detail', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ article_id: m[1] }),
  })
  const info = data?.data?.article_info
  if (!info) return null
  return {
    views: info.view_count,
    likes: info.digg_count,
    comments: info.comment_count,
    collects: info.collect_count,
  }
}

/** https://zhuanlan.zhihu.com/p/<id> */
async function fetchZhihu(postUrl: string): Promise<Partial_ | null> {
  const m = /zhuanlan\.zhihu\.com\/p\/(\d+)/.exec(postUrl) || /zhihu\.com\/p\/(\d+)/.exec(postUrl)
  if (!m) return null
  const data = await getJson(`https://www.zhihu.com/api/v4/articles/${m[1]}`)
  if (!data || typeof data !== 'object') return null
  return {
    views: typeof data.visit_count === 'number' ? data.visit_count : undefined,
    likes: data.voteup_count,
    comments: data.comment_count,
  }
}

const FETCHERS: Record<string, (url: string) => Promise<Partial_ | null>> = {
  csdn: fetchCsdn,
  juejin: fetchJuejin,
  zhihu: fetchZhihu,
}

/** 会自动取数的平台，UI 用它决定「自动 / 手填」标签 */
export const AUTO_METRIC_PLATFORMS = Object.keys(FETCHERS)

export interface MetricsSyncResult {
  updated: number
  skipped: number
  failed: Array<{ platform: string; reason: string }>
}

/**
 * 刷新所有「有链接且能自动取数」的目标
 *
 * 一次只跑一轮，不做重试：指标不是实时数据，失败就等下次或手填。
 */
export async function syncAllMetrics(): Promise<MetricsSyncResult> {
  const records = await loadPerf()
  const result: MetricsSyncResult = { updated: 0, skipped: 0, failed: [] }

  for (const record of records) {
    for (const target of record.targets) {
      const fetcher = FETCHERS[target.platform]
      if (!fetcher || target.urlKind !== 'published') {
        result.skipped += 1
        continue
      }
      try {
        const data = await fetcher(target.postUrl)
        if (!data || data.views === undefined) {
          result.skipped += 1
          continue
        }
        await upsertSnapshot(record.contentId, target.platform, {
          at: Date.now(),
          source: 'api',
          ...data,
        })
        result.updated += 1
      } catch (error) {
        const reason = (error as Error).message || '未知错误'
        logger.warn(`metrics failed ${target.platform}: ${reason}`)
        result.failed.push({ platform: target.platform, reason })
      }
    }
  }

  logger.info(`metrics synced: updated ${result.updated}, skipped ${result.skipped}`)
  return result
}
