/**
 * B 层：创作者后台页面读数（浏览器助手）
 *
 * 思路和登录态实测一样：用用户已登录的浏览器打开后台列表页，读 DOM 里的数字，读完就关。
 * 平台改版很频繁，所以每个平台的配置默认 enabled:false —— 只有真机验收过的才打开；
 * 没打开的、读不到的，一律退回「手填」（C 层），不显示假 0。
 */
import type { MetricSnapshotRecord } from '@ugaeo/core'
import { saveSnapshot } from '../db/metrics'

export interface MetricsProbeConfig {
  platform: string
  label: string
  enabled: boolean
  /** 打开的后台地址（需已登录） */
  url: string
  rowSelector: string
  titleSelector: string
  fieldSelectors: Partial<Record<'views' | 'likes' | 'comments' | 'collects' | 'shares', string>>
  note?: string
}

/**
 * 首批配置：选择器按各平台 2026 版后台常见的结构预填，但都保持 enabled:false。
 * 要启用必须真机打开后台、确认能读到自己那篇内容的数字后，改成 true 并记录验收日期。
 */
export const METRICS_PROBES: MetricsProbeConfig[] = [
  {
    platform: 'xiaohongshu',
    label: '小红书创作服务平台',
    enabled: false,
    url: 'https://creator.xiaohongshu.com/creator/notes',
    rowSelector: '.note-item, [class*="note-item"], [class*="card"]',
    titleSelector: '.title, [class*="title"]',
    fieldSelectors: { views: '[class*="view"], [class*="read"]', likes: '[class*="like"]', comments: '[class*="comment"]' },
    note: '需在 creator.xiaohongshu.com 登录；未实测前请手填',
  },
  {
    platform: 'toutiao',
    label: '头条号后台',
    enabled: false,
    url: 'https://mp.toutiao.com/profile_v4/manage/content/all',
    rowSelector: 'tr, [class*="content-card"], [class*="article-item"]',
    titleSelector: 'a, [class*="title"]',
    fieldSelectors: { views: '[class*="read"], [class*="show"]', likes: '[class*="digg"], [class*="like"]', comments: '[class*="comment"]' },
    note: '需在 mp.toutiao.com 登录；未实测前请手填',
  },
  {
    platform: 'baijiahao',
    label: '百家号后台',
    enabled: false,
    url: 'https://baijiahao.baidu.com/builder/rc/content',
    rowSelector: 'tr, [class*="content-item"]',
    titleSelector: '[class*="title"], a',
    fieldSelectors: { views: '[class*="read"], [class*="view"]', likes: '[class*="like"]', comments: '[class*="comment"]' },
    note: '需在 baijiahao.baidu.com 登录；未实测前请手填',
  },
  {
    platform: 'weixin',
    label: '公众号内容管理',
    enabled: false,
    url: 'https://mp.weixin.qq.com/',
    rowSelector: '.weui-desktop-mass__item, [class*="mass"]',
    titleSelector: '[class*="title"]',
    fieldSelectors: { views: '[class*="read"]', likes: '[class*="like"]' },
    note: '公众号后台结构变动频繁；未实测前请手填',
  },
  {
    platform: 'weibo',
    label: '微博内容管理',
    enabled: false,
    url: 'https://weibo.com/',
    rowSelector: '[class*="card"], .WB_cardwrap',
    titleSelector: '[class*="txt"]',
    fieldSelectors: { views: '[class*="read"]', likes: '[class*="like"]', comments: '[class*="comment"]', shares: '[class*="forward"], [class*="repost"]' },
    note: '微博网页版需要登录；未实测前请手填',
  },
  {
    platform: 'douyin',
    label: '抖音创作者中心',
    enabled: false,
    url: 'https://creator.douyin.com/creator-micro/content/manage',
    rowSelector: '[class*="content-card"], [class*="video-card"], tr',
    titleSelector: '[class*="title"]',
    fieldSelectors: { views: '[class*="play"], [class*="view"]', likes: '[class*="like"]', comments: '[class*="comment"]' },
    note: '抖音图文与视频共用后台；未实测前请手填',
  },
]

export const ENABLED_PROBES = METRICS_PROBES.filter(p => p.enabled)

/** 把后台里的「1.2万」「3,456」「12.3w」「播放 88」解析成数字，解析不了返回 undefined */
export function parseMetricText(raw: string | undefined | null): number | undefined {
  if (raw === undefined || raw === null) return undefined
  const text = String(raw).replace(/,/g, '').trim()
  if (!text) return undefined
  const match = /(\d+(?:\.\d+)?)\s*([万wWkK千]?)/.exec(text)
  if (!match) return undefined
  const base = Number(match[1])
  if (!Number.isFinite(base)) return undefined
  const unit = match[2]
  if (unit === '万' || unit === 'w' || unit === 'W') return Math.round(base * 10000)
  if (unit === '千' || unit === 'k' || unit === 'K') return Math.round(base * 1000)
  return Math.round(base)
}

export interface ProbeRow {
  title: string
  fields: Record<string, string>
}

/** 按标题匹配出对应行（优先完全相等，其次包含），并解析出各字段数字 */
export function matchProbeMetrics(
  rows: ProbeRow[],
  projectTitle: string
): Partial<Record<'views' | 'likes' | 'comments' | 'collects' | 'shares', number>> | null {
  const clean = (projectTitle || '').trim()
  if (!clean || !rows.length) return null
  const pick =
    rows.find(row => row.title.trim() === clean) ||
    rows.find(row => !!row.title.trim() && (row.title.includes(clean.slice(0, 12)) || clean.includes(row.title.trim().slice(0, 12))))
  if (!pick) return null
  const out: Partial<Record<'views' | 'likes' | 'comments' | 'collects' | 'shares', number>> = {}
  for (const key of ['views', 'likes', 'comments', 'collects', 'shares'] as const) {
    const value = parseMetricText(pick.fields[key])
    if (value !== undefined) out[key] = value
  }
  return Object.keys(out).length ? out : null
}

export interface ProbeTarget {
  projectId: string
  platform: string
  postUrl: string
  title: string
}

export interface ProbeRunResult {
  updated: number
  failed: Array<{ projectId: string; platform: string; reason: string }>
  /** 未启用配置的平台数（界面提示用手填） */
  unverified: number
}

type ChromeTabsLike = {
  create: (props: { url: string; active: boolean }) => Promise<{ id?: number }>
  get?: (tabId: number) => Promise<{ status?: string }>
  remove?: (tabId: number) => Promise<void>
}

async function waitForComplete(tabId: number, timeoutMs = 20000): Promise<void> {
  const tabs = (chrome.tabs || {}) as unknown as ChromeTabsLike
  if (!tabs.get) return
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const tab = await tabs.get(tabId)
      if (tab?.status === 'complete') return
    } catch {
      return
    }
    await new Promise(resolve => setTimeout(resolve, 600))
  }
}

/**
 * 运行所有已启用（真机验收过）的页面读数探针
 *
 * 同轮最多 20 个页面、串行打开、不抢焦点、读完关标签；
 * 打不开或读不到就记 failed 不重试，等下一轮或用户手填。
 */
export async function runPageProbes(targets: ProbeTarget[], maxPages = 20): Promise<ProbeRunResult> {
  const result: ProbeRunResult = { updated: 0, failed: [], unverified: 0 }
  const configs = new Map(ENABLED_PROBES.map(c => [c.platform, c]))
  const tabs = (globalThis as { chrome?: { tabs?: ChromeTabsLike; scripting?: { executeScript: Function } } }).chrome
  let opened = 0

  for (const target of targets) {
    const config = configs.get(target.platform)
    if (!config) {
      result.unverified += 1
      continue
    }
    if (opened >= maxPages) break
    if (!tabs?.tabs?.create || !tabs?.scripting?.executeScript) {
      result.failed.push({ projectId: target.projectId, platform: target.platform, reason: '浏览器不支持后台页面读数' })
      continue
    }
    opened += 1
    let tabId: number | undefined
    try {
      const tab = await tabs.tabs.create({ url: config.url, active: false })
      tabId = tab?.id
      if (!tabId) throw new Error('无法打开后台标签页')
      await waitForComplete(tabId)
      const injected = await tabs.scripting.executeScript({
        target: { tabId },
        args: [config.rowSelector, config.titleSelector, config.fieldSelectors],
        func: (rowSelector: string, titleSelector: string, fieldSelectors: Record<string, string>) => {
          const rows = Array.from(document.querySelectorAll(rowSelector)).slice(0, 80)
          return rows.map(row => {
            const titleEl = row.querySelector(titleSelector)
            const fields: Record<string, string> = {}
            for (const [key, selector] of Object.entries(fieldSelectors || {})) {
              const el = (row.querySelector(selector) as HTMLElement | null) || null
              if (el) fields[key] = (el.textContent || '').trim()
            }
            return { title: (titleEl?.textContent || '').trim(), fields }
          })
        },
      })
      const rows = (Array.isArray(injected) ? injected[0]?.result : []) as ProbeRow[] | undefined
      const metrics = matchProbeMetrics(rows || [], target.title)
      if (!metrics) {
        result.failed.push({ projectId: target.projectId, platform: target.platform, reason: '未在后台列表匹配到这篇内容' })
        continue
      }
      const now = Date.now()
      const record: MetricSnapshotRecord = {
        id: `snap-page-${target.projectId}-${target.platform}-${now}`,
        projectId: target.projectId,
        platform: target.platform,
        at: now,
        source: 'page',
        ...metrics,
      }
      await saveSnapshot(record)
      result.updated += 1
    } catch (error) {
      result.failed.push({ projectId: target.projectId, platform: target.platform, reason: (error as Error).message || '读取失败' })
    } finally {
      if (tabId && tabs?.tabs?.remove) {
        await tabs.tabs.remove(tabId).catch(() => undefined)
      }
    }
  }
  return result
}
