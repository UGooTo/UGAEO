/**
 * 热榜数据模型（v5.1）
 *
 * 六个平台统一成 HotItem / HotBoard；HotContext 记录「这个选题从哪条热点来」，
 * 随项目保存在 ContentProject.meta.hotContext，用于潜力自检与复盘。
 */
export const HOT_PLATFORMS = [
  { id: 'weibo', name: '微博' },
  { id: 'douyin', name: '抖音' },
  { id: 'zhihu', name: '知乎' },
  { id: 'bilibili', name: 'B站' },
  { id: 'baidu', name: '百度' },
  { id: 'toutiao', name: '头条' },
] as const

export type HotPlatformId = (typeof HOT_PLATFORMS)[number]['id']

export const HOT_PLATFORM_IDS: HotPlatformId[] = HOT_PLATFORMS.map(p => p.id)

export function hotPlatformName(id: string): string {
  return HOT_PLATFORMS.find(p => p.id === id)?.name || id
}

export interface HotItem {
  rank: number
  title: string
  /** 热度文案（如 60万 / 1099 万热度）；源未提供时为空 */
  heat?: string
  url?: string
}

export type HotBoardSource = 'worker' | 'direct' | 'cache'

export interface HotBoard {
  platform: HotPlatformId
  name: string
  items: HotItem[]
  fetchedAt: number
  source: HotBoardSource
  /** 本次抓取失败、返回的是上次缓存 */
  stale?: boolean
  error?: string
}

export interface HotContext {
  platform: HotPlatformId
  rank: number
  title: string
  heat?: string
  url?: string
  fetchedAt: number
}
