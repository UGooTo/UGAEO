/**
 * A 层：公开接口自动取数（CSDN / 掘金 / 知乎）
 *
 * 只调公开可读的接口，不模拟登录、不带 Cookie；
 * 取不到就返回 null，由上层标「待手填」而不是显示假 0。
 */
import type { MetricsSnapshot } from '@ugaeo/core'

export type PublicMetrics = Partial<Pick<MetricsSnapshot, 'views' | 'likes' | 'comments' | 'collects' | 'shares'>>

const TIMEOUT = 8000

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
async function fetchCsdn(postUrl: string): Promise<PublicMetrics | null> {
  const m = /blog\.csdn\.net\/([^/]+)\/article\/details\/(\d+)/.exec(postUrl)
  if (!m) return null
  const [, user, articleId] = m
  const list = await getJson(
    `https://blog.csdn.net/community/home-api/v1/get-business-list?page=1&size=50&businessType=blog&noMore=false&username=${encodeURIComponent(user)}`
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
async function fetchJuejin(postUrl: string): Promise<PublicMetrics | null> {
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
async function fetchZhihu(postUrl: string): Promise<PublicMetrics | null> {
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

const FETCHERS: Record<string, (url: string) => Promise<PublicMetrics | null>> = {
  csdn: fetchCsdn,
  juejin: fetchJuejin,
  zhihu: fetchZhihu,
}

export const AUTO_METRIC_PLATFORMS = Object.keys(FETCHERS)

export function hasPublicFetcher(platform: string): boolean {
  return !!FETCHERS[platform]
}

export async function fetchPublicMetrics(platform: string, postUrl: string): Promise<PublicMetrics | null> {
  const fetcher = FETCHERS[platform]
  if (!fetcher) return null
  return fetcher(postUrl)
}
