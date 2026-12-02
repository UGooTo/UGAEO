import type { Platform, SyncResult } from '../lib/types'
import {
  CAPABILITY_TIER_HINT,
  CAPABILITY_TIER_LABEL,
  CONTENT_KIND_LABEL,
  getPlatformProfile,
  resolveCapabilityTier,
  resolvePublishLayer,
} from '@ugaeo/core'

// 图标组件放在 src/components 下，控制台和弹窗共用同一套「平台自带图标 / 字母头像」逻辑
export { PlatformIcon } from '../../components/platform-icon'

export function AuthPill({
  authed,
  username,
  authMode,
  needsProbe,
}: {
  authed: boolean
  username?: string
  /** 'public' 表示平台不需要登录，不能显示成「已登录」 */
  authMode?: 'cookie' | 'public'
  /** 登录态只能在页面上实测，被动刷新拿不到结论 */
  needsProbe?: boolean
}) {
  if (needsProbe && !authed) {
    return (
      <span className="uga-chip bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        待检测 · 点「重新检测」
      </span>
    )
  }

  if (authed && authMode === 'public') {
    return (
      <span className="uga-chip bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
        <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
        无需登录
      </span>
    )
  }

  return authed ? (
    <span className="uga-chip bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300">
      <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
      已登录{username ? ` · ${username}` : ''}
    </span>
  ) : (
    <span className="uga-chip bg-muted text-muted-foreground">
      <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60" />
      未登录
    </span>
  )
}

/**
 * 发布能力徽标
 *
 * `compact` 是给同步页的平台卡片用的：那一格只有 200 出头宽，
 * 放「AI 自动发布」会把平台名挤成「微信…」。短标签 + title 全称，两样都不丢。
 */
export function PublishCapability({ platform, compact }: { platform: Platform; compact?: boolean }) {
  const layer = resolvePublishLayer(platform)
  const short = compact ? 'px-1.5 text-[10px]' : ''
  if (layer === 'direct') {
    return (
      <span
        className={`uga-chip flex-shrink-0 border border-primary/30 text-primary ${short}`}
        title="可直发"
      >
        {compact ? '直发' : '可直发'}
      </span>
    )
  }
  if (layer === 'ai') {
    return (
      <span
        className={`uga-chip flex-shrink-0 border border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300 ${short}`}
        title="AI 自动发布"
      >
        {compact ? 'AI' : 'AI 自动发布'}
      </span>
    )
  }
  return (
    <span
      className={`uga-chip flex-shrink-0 bg-muted text-muted-foreground ${short}`}
      title="没有统一文章编辑器，只能人工填写"
    >
      {compact ? '词条' : '词条平台'}
    </span>
  )
}

/**
 * 内容形态标签：图文类 / 资讯类
 *
 * 只做展示，不参与分组 —— 层级由发布能力决定，形态是另一个维度。
 */
export function ContentKindTag({ platformId }: { platformId: string }) {
  const kind = getPlatformProfile(platformId).kind
  const cls =
    kind === 'news'
      ? 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300'
      : 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'
  return <span className={`uga-chip ${cls}`}>{CONTENT_KIND_LABEL[kind]}</span>
}

/**
 * 能力档位徽标（L1 直发 / L2 AI / L3 人工）
 *
 * 账号页的核心「能力」表达：形态决定它出现在哪一格目录，能力只在这里当徽标，
 * 不再拿能力当分组 —— 同一个平台既能直发又是图文，两个维度不该抢位置。
 */
export function CapabilityTierBadge({
  platform,
}: {
  platform: Pick<Platform, 'id' | 'capabilities' | 'noEditor' | 'adapted'>
}) {
  const tier = resolveCapabilityTier(platform)
  const cls =
    tier === 'L1'
      ? 'border border-primary/35 bg-primary/5 text-primary'
      : tier === 'L2'
        ? 'border border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300'
        : tier === 'L3'
          ? 'border border-border bg-muted text-muted-foreground'
          : 'border border-dashed border-border text-muted-foreground/70'
  return (
    <span className={`uga-chip ${cls}`} title={CAPABILITY_TIER_HINT[tier]}>
      {CAPABILITY_TIER_LABEL[tier]}
    </span>
  )
}

/**
 * 登录状态：圆点 + 文字
 *
 * 比胶囊更省横向空间，一行能放下状态和用户名；五种状态用颜色区分，
 * 「待检测」和「异常」都必须各自可见，不能都塌成「未登录」。
 */
export function AccountStatus({
  platform,
  compact,
}: {
  platform: Pick<Platform, 'isAuthenticated' | 'authMode' | 'needsProbe' | 'error' | 'username' | 'adapted'>
  compact?: boolean
}) {
  const { isAuthenticated, authMode, needsProbe, error, username, adapted } = platform

  const state = adapted === false
    ? { dot: 'bg-slate-300', text: '仅登记', tone: 'text-muted-foreground/70' }
    : needsProbe && !isAuthenticated
    ? { dot: 'bg-amber-500', text: '待检测', tone: 'text-amber-700 dark:text-amber-400' }
    : isAuthenticated && authMode === 'public'
      ? { dot: 'bg-sky-500', text: '无需登录', tone: 'text-sky-700 dark:text-sky-400' }
      : isAuthenticated && error
        ? { dot: 'bg-red-500', text: '异常', tone: 'text-red-600 dark:text-red-400' }
        : isAuthenticated
          ? { dot: 'bg-emerald-500', text: '正常', tone: 'text-emerald-700 dark:text-emerald-400' }
          : { dot: 'bg-slate-400', text: '未登录', tone: 'text-muted-foreground' }

  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] ${state.tone}`} title={error || undefined}>
      <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${state.dot}`} />
      <span className="whitespace-nowrap">{state.text}</span>
      {!compact && username && <span className="truncate text-muted-foreground/70">· {username}</span>}
    </span>
  )
}

export function ResultPill({ result }: { result: SyncResult }) {
  if (!result.success) {
    return <span className="uga-chip bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">失败</span>
  }
  if (result.reviewStatus === 'rejected') {
    return <span className="uga-chip bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">未过审</span>
  }
  if (result.reviewStatus === 'reviewing') {
    return <span className="uga-chip bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">审核中</span>
  }
  if (result.draftOnly) {
    return <span className="uga-chip bg-muted text-muted-foreground">草稿</span>
  }
  return <span className="uga-chip bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300">已发布</span>
}
