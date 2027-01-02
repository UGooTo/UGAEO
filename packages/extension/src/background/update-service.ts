/**
 * 更新检查：对比 GitHub Release 与本地 manifest 版本
 *
 * 这里只负责「发现新版本」：
 * - 定时问一次 GitHub Release，有新版本就在控制台提示并挂角标；
 * - 真正替换文件由「设置 → 版本更新」的原地升级完成（用户授权扩展目录后覆盖同目录并自动 reload），
 *   或在应用商店上架后由浏览器自动更新；解压安装的扩展本身没有浏览器级静默更新。
 *
 * 频次：48 小时一次（用户指定）。GitHub 未认证接口限 60 次/小时/IP，两天一次更不是问题；
 * 结果同样缓存到 storage —— 页面切来切去不会反复打接口。
 */
import { isNewerVersion, normalizeVersion } from '@ugaeo/core'
import { createLogger } from '../lib/logger'

const logger = createLogger('Update')

const RELEASE_API = 'https://api.github.com/repos/UGooTo/UGAEO/releases/latest'
const CACHE_KEY = 'ugaeoUpdateCheck'
const SETTINGS_KEY = 'ugaeoUpdateSettings'
const CACHE_TTL = 48 * 60 * 60 * 1000

export interface ReleaseAsset {
  name: string
  /** 浏览器直接下载地址（github.com/releases/download/…，部分网络会连不上） */
  url: string
  size: number
  /**
   * GitHub API 资产地址（api.github.com/repos/.../releases/assets/{id}）。
   * 配合 `Accept: application/octet-stream` 使用，可绕开 github.com 直链被墙的情况，
   * 扩展内一键更新的下载优先走这里。
   */
  apiUrl?: string
}

export interface UpdateInfo {
  current: string
  latest: string
  hasUpdate: boolean
  /** Release 页面 */
  pageUrl: string
  /** 更新说明（已截断） */
  notes: string
  publishedAt: string
  assets: ReleaseAsset[]
  checkedAt: number
  /** 检查失败时的原因，界面上要能说清「是没网还是被限流」 */
  error?: string
}

export interface UpdateSettings {
  /** 是否自动检查（默认开） */
  autoCheck: boolean
  /** 已授权扩展目录后，打开「设置 → 版本更新」时自动原地更新（默认关，避免意外重载） */
  autoUpdate?: boolean
}

export const DEFAULT_UPDATE_SETTINGS: UpdateSettings = { autoCheck: true, autoUpdate: false }

export async function getUpdateSettings(): Promise<UpdateSettings> {
  try {
    const stored = await chrome.storage.local.get(SETTINGS_KEY)
    return { ...DEFAULT_UPDATE_SETTINGS, ...(stored[SETTINGS_KEY] || {}) }
  } catch {
    return DEFAULT_UPDATE_SETTINGS
  }
}

export async function saveUpdateSettings(next: Partial<UpdateSettings>): Promise<void> {
  const current = await getUpdateSettings()
  await chrome.storage.local.set({ [SETTINGS_KEY]: { ...current, ...next } })
}

function currentVersion(): string {
  try {
    return chrome.runtime.getManifest().version
  } catch {
    return '0.0.0'
  }
}

/** 更新说明太长会撑爆弹窗，只留前 1200 字 */
function trimNotes(body: unknown): string {
  if (typeof body !== 'string') return ''
  const text = body.replace(/\r\n/g, '\n').trim()
  return text.length > 1200 ? `${text.slice(0, 1200)}…` : text
}

async function readCache(): Promise<UpdateInfo | null> {
  try {
    const stored = await chrome.storage.local.get(CACHE_KEY)
    return (stored[CACHE_KEY] as UpdateInfo) || null
  } catch {
    return null
  }
}

async function writeCache(info: UpdateInfo): Promise<void> {
  try {
    await chrome.storage.local.set({ [CACHE_KEY]: info })
  } catch {
    /* 缓存失败不影响本次结果 */
  }
}

/**
 * 检查更新
 * @param force 忽略缓存直接请求（用户点「立即检查」时用）
 */
export async function checkForUpdate(force = false): Promise<UpdateInfo | null> {
  const current = currentVersion()
  const cached = await readCache()

  if (!force && cached && Date.now() - cached.checkedAt < CACHE_TTL) {
    // 本地版本可能刚升级过，缓存的结论要按当前版本重算
    return { ...cached, current, hasUpdate: isNewerVersion(cached.latest, current) }
  }

  try {
    const response = await fetch(RELEASE_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      cache: 'no-store',
    })

    if (!response.ok) {
      const reason =
        response.status === 403 || response.status === 429
          ? 'GitHub 接口限流了，稍后再试'
          : `GitHub 返回 ${response.status}`
      logger.warn('update check failed:', reason)
      const fallback = cached ? { ...cached, current, error: reason } : null
      if (fallback) return { ...fallback, hasUpdate: isNewerVersion(fallback.latest, current) }
      return {
        current,
        latest: current,
        hasUpdate: false,
        pageUrl: 'https://github.com/UGooTo/UGAEO/releases',
        notes: '',
        publishedAt: '',
        assets: [],
        checkedAt: Date.now(),
        error: reason,
      }
    }

    const data = (await response.json()) as {
      tag_name?: string
      html_url?: string
      body?: string
      published_at?: string
      assets?: Array<{ id?: number; name?: string; browser_download_url?: string; size?: number }>
    }

    const latest = normalizeVersion(data.tag_name || '')
    const info: UpdateInfo = {
      current,
      latest,
      hasUpdate: isNewerVersion(latest, current),
      pageUrl: data.html_url || 'https://github.com/UGooTo/UGAEO/releases',
      notes: trimNotes(data.body),
      publishedAt: data.published_at || '',
      assets: (data.assets || [])
        .filter(asset => asset.name && asset.browser_download_url)
        .map(asset => ({
          name: asset.name as string,
          url: asset.browser_download_url as string,
          size: asset.size || 0,
          ...(typeof asset.id === 'number'
            ? { apiUrl: `https://api.github.com/repos/UGooTo/UGAEO/releases/assets/${asset.id}` }
            : {}),
        })),
      checkedAt: Date.now(),
    }

    await writeCache(info)
    await reflectBadge(info)
    return info
  } catch (error) {
    const reason = (error as Error).message || '网络异常'
    logger.warn('update check error:', reason)
    if (cached) {
      return {
        ...cached,
        current,
        hasUpdate: isNewerVersion(cached.latest, current),
        error: reason,
      }
    }
    return null
  }
}

/** 有新版本时在扩展图标上挂一个小标记；没有就清掉 */
async function reflectBadge(info: UpdateInfo): Promise<void> {
  try {
    if (!chrome.action?.setBadgeText) return
    await chrome.action.setBadgeText({ text: info.hasUpdate ? '↑' : '' })
    if (info.hasUpdate) {
      await chrome.action.setBadgeBackgroundColor({ color: '#10b981' })
    }
  } catch {
    /* 部分环境没有 action API，忽略 */
  }
}

/** 定时任务的入口：自动检查开着才跑 */
export async function autoCheckForUpdate(): Promise<void> {
  const settings = await getUpdateSettings()
  if (!settings.autoCheck) return
  await checkForUpdate(false)
}

/** 用户点「立即检查」：强制刷新并同步图标标记 */
export async function refreshUpdate(force = true): Promise<UpdateInfo | null> {
  return checkForUpdate(force)
}
