/**
 * 账号台账的视图口径
 *
 * 放在 core 里的原因：账号页、CLI、MCP 都要回答同样几个问题 ——
 * 「这个平台属于哪一类」「它能不能自动发」「今天发了几篇」「最近一次成没成」。
 * 口径只写一份，界面换了排版也不会两边不一致。
 *
 * 三条约定（和 platform-profiles 的分工）：
 * - **形态**（图文 / 资讯 / 词条 / 工具）决定它出现在目录的哪一格
 * - **能力**（L1 直发 / L2 AI / L3 人工）只做徽标，不参与分组
 * - **状态**（已登录 / 待检测 / 失败）只做筛选与提示，不改分类
 */
import { getPlatformProfile, isLocalToolPlatform, resolvePublishLayer } from '../adapters/platform-profiles'
import { getCatalogEntry } from './catalog'

/** 目录分类：图文 / 资讯 / 视频 / 词条与问答 / 本地工具 */
export type AccountCategory = 'graphic' | 'news' | 'video' | 'manual' | 'tool'

/** 接入能力档位：L1 官方直发 / L2 AI 自动 / L3 人工填写 / L4 仅登记 */
export type CapabilityTier = 'L1' | 'L2' | 'L3' | 'L4'

export const ACCOUNT_CATEGORY_LABEL: Record<AccountCategory, string> = {
  graphic: '图文账号',
  news: '资讯账号',
  video: '视频账号',
  manual: '词条与问答',
  tool: '本地工具',
}

export const CAPABILITY_TIER_LABEL: Record<CapabilityTier, string> = {
  L1: 'L1 直发',
  L2: 'L2 AI',
  L3: 'L3 人工',
  L4: 'L4 仅登记',
}

/** 徽标下面那行解释，只在详情里出现，列表里不占地方 */
export const CAPABILITY_TIER_HINT: Record<CapabilityTier, string> = {
  L1: '有直发接口，填完内容脚本可直接点下发布',
  L2: '有编辑器但无直发接口，AI 改好标题摘要后填表并点发布，点不到退回草稿',
  L3: '没有统一文章编辑器，只能打开入口页人工填写',
  L4: '还没有适配器：只登记账号与主页，做资产台账与数据归因，不参与自动发布',
}

export interface AccountMeta {
  id: string
  name?: string
  capabilities?: string[]
  noEditor?: boolean
  /** 有没有适配器。目录里登记的未适配平台传 false，用来区分 L4 仅登记 */
  adapted?: boolean
}

/**
 * 形态分类：工具 → 词条 → 目录登记 → profile 兜底
 *
 * 目录是唯一真源：未适配平台不在 PLATFORM_PROFILES 里，只看 profile 会全部
 * 落到默认值 graphic（一点号、快传号会被算成图文账号）。目录里没登记的
 * 才回退到 profile，保证以后漏登记也不会崩。
 */
export function resolveAccountCategory(meta: AccountMeta): AccountCategory {
  if (isLocalToolPlatform(meta.id)) return 'tool'
  if (meta.noEditor) return 'manual'
  const entry = getCatalogEntry(meta.id)
  if (entry) {
    if (entry.contentType === 'video') return 'video'
    if (entry.contentType === 'form') return 'manual'
    return entry.contentType
  }
  return getPlatformProfile(meta.id).kind
}

/** 能力档位：没适配器的一律 L4，其余映射发布层级，避免两套判断各说各话 */
export function resolveCapabilityTier(meta: AccountMeta): CapabilityTier {
  if (meta.adapted === false) return 'L4'
  const layer = resolvePublishLayer(meta)
  if (layer === 'direct') return 'L1'
  if (layer === 'ai') return 'L2'
  return 'L3'
}

// ── 活跃度 ──────────────────────────────────────────────

/** 只取用得到的字段，控制台 / CLI 的 history 结构都兼容 */
export interface HistoryLike {
  startTime: number
  title?: string
  results?: Array<{
    platform: string
    success: boolean
    error?: string
    message?: string
    postUrl?: string
  }>
}

export interface AccountActivity {
  /** 今天成功发出去几次 */
  today: number
  /** 近 7 天成功次数 */
  week: number
  /** 最近一次动作（不论成败）的时间戳 */
  lastAt?: number
  lastOk?: boolean
  /** 最近一次动作对应的文章标题 */
  lastTitle?: string
  lastError?: string
}

const DAY = 24 * 60 * 60 * 1000

function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * 从同步历史里算某个平台的动作情况
 *
 * 只认 `results` 里真的出现过的平台：一次同步发 10 个平台，
 * 另一个平台不该被算成「今天发过」。
 */
export function buildAccountActivity(
  history: HistoryLike[],
  platformId: string,
  now: number = Date.now()
): AccountActivity {
  const dayStart = startOfDay(now)
  const weekStart = dayStart - 6 * DAY

  let today = 0
  let week = 0
  let last: { at: number; ok: boolean; title?: string; error?: string } | undefined

  for (const item of history) {
    const result = (item.results || []).find(r => r.platform === platformId)
    if (!result) continue

    const at = item.startTime
    if (result.success && at >= dayStart) today += 1
    if (result.success && at >= weekStart) week += 1

    if (!last || at > last.at) {
      last = {
        at,
        ok: result.success,
        title: item.title,
        error: result.error || result.message,
      }
    }
  }

  return {
    today,
    week,
    lastAt: last?.at,
    lastOk: last?.ok,
    lastTitle: last?.title,
    lastError: last?.error,
  }
}

/** 某个平台的发布流水，按时间倒序，详情抽屉的「发布日志」用 */
export interface AccountLogEntry {
  at: number
  title: string
  ok: boolean
  error?: string
  message?: string
  postUrl?: string
}

export function buildAccountLog(
  history: HistoryLike[],
  platformId: string,
  limit = 20
): AccountLogEntry[] {
  const entries: AccountLogEntry[] = []
  for (const item of history) {
    const result = (item.results || []).find(r => r.platform === platformId)
    if (!result) continue
    entries.push({
      at: item.startTime,
      title: item.title || '未命名内容',
      ok: result.success,
      error: result.error,
      message: result.message,
      postUrl: result.postUrl,
    })
  }
  return entries.sort((a, b) => b.at - a.at).slice(0, limit)
}

// ── 待处理 ──────────────────────────────────────────────

export interface AccountStatusLike {
  id: string
  isAuthenticated: boolean
  needsProbe?: boolean
  error?: string
}

/**
 * 待处理 = 需要用户动手的账号
 *
 * 刻意**不**把「未登录」算进来：新装用户几十个平台都没登录，
 * 全算进来这个数字会变成 25，天天挂红点反而没人看。
 * 这里只收「本来能用、现在出问题」的：待实测、已登录但报错、最近一次发布失败。
 */
export function isAccountPending(
  platform: AccountStatusLike,
  activity: AccountActivity,
  now: number = Date.now()
): boolean {
  if (platform.needsProbe) return true
  if (platform.isAuthenticated && platform.error) return true
  if (!activity.lastOk && activity.lastAt && now - activity.lastAt < 7 * DAY) return true
  return false
}

// ── 筛选 ────────────────────────────────────────────────

export type AuthFilter = 'all' | 'authed' | 'unauthed' | 'pending' | 'public'

export interface AccountFilter {
  category?: 'all' | AccountCategory
  tier?: 'all' | CapabilityTier
  auth?: AuthFilter
  keyword?: string
}

export interface FilterableAccount extends AccountMeta, AccountStatusLike {
  authMode?: 'cookie' | 'public'
  username?: string
}

export function filterAccounts<T extends FilterableAccount>(
  accounts: T[],
  filter: AccountFilter,
  activityOf: (id: string) => AccountActivity,
  now: number = Date.now()
): T[] {
  const kw = (filter.keyword || '').trim().toLowerCase()
  const category = filter.category || 'all'
  const tier = filter.tier || 'all'
  const auth = filter.auth || 'all'

  return accounts.filter(p => {
    if (category !== 'all' && resolveAccountCategory(p) !== category) return false
    if (tier !== 'all' && resolveCapabilityTier(p) !== tier) return false

    if (auth === 'authed' && !p.isAuthenticated) return false
    if (auth === 'unauthed' && p.isAuthenticated) return false
    if (auth === 'public' && p.authMode !== 'public') return false
    if (auth === 'pending' && !isAccountPending(p, activityOf(p.id), now)) return false

    if (kw) {
      const name = (p.name || '').toLowerCase()
      const user = (p.username || '').toLowerCase()
      if (!name.includes(kw) && !user.includes(kw) && !p.id.toLowerCase().includes(kw)) return false
    }
    return true
  })
}

// ── 排序 ────────────────────────────────────────────────

/**
 * 台账排序：能用的在前 → 能力强的在前 → order → 名称
 *
 * 直接按 profile 的 order 排会把词条平台（order 40~50）顶到最上面，
 * 而图文账号（order 100）沉到下面 —— 用户打开账号页第一眼看到的是
 * 「IT之家 / InfoQ / 百度知道」，实际天天用的是知乎掘金。
 */
export function sortAccounts<T extends FilterableAccount>(accounts: T[]): T[] {
  return [...accounts].sort((a, b) => {
    if (a.isAuthenticated !== b.isAuthenticated) return a.isAuthenticated ? -1 : 1

    const tierA = resolveCapabilityTier(a)
    const tierB = resolveCapabilityTier(b)
    if (tierA !== tierB) return tierA < tierB ? -1 : 1

    const diff = getPlatformProfile(a.id).order! - getPlatformProfile(b.id).order!
    if (diff !== 0) return diff
    return (a.name || a.id).localeCompare(b.name || b.id, 'zh-Hans-CN')
  })
}

// ── 目录计数 ────────────────────────────────────────────

export interface CategoryCounts {
  all: number
  graphic: number
  news: number
  video: number
  manual: number
  tool: number
  pending: number
}

export function buildCategoryCounts(
  accounts: FilterableAccount[],
  activityOf: (id: string) => AccountActivity,
  now: number = Date.now()
): CategoryCounts {
  const counts: CategoryCounts = { all: 0, graphic: 0, news: 0, video: 0, manual: 0, tool: 0, pending: 0 }
  for (const p of accounts) {
    counts.all += 1
    counts[resolveAccountCategory(p)] += 1
    if (isAccountPending(p, activityOf(p.id), now)) counts.pending += 1
  }
  return counts
}

export function buildTierCounts(accounts: AccountMeta[]): Record<'all' | CapabilityTier, number> {
  const counts = { all: accounts.length, L1: 0, L2: 0, L3: 0, L4: 0 } as Record<'all' | CapabilityTier, number>
  for (const p of accounts) counts[resolveCapabilityTier(p)] += 1
  return counts
}
