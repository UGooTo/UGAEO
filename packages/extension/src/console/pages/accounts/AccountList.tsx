import { AlertTriangle, ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import type { AccountActivity, Platform } from './types'
import { AccountStatus, CapabilityTierBadge } from '../../components/PlatformBadge'
import { PlatformIcon } from '../../../components/platform-icon'
import { formatRelative } from '../../lib/format'

/**
 * 账号台账列表
 *
 * 一行一个账号，列固定：账号 / 能力 / 状态 / 近 7 天 / 最近动作 / 操作。
 * 整行可点进详情抽屉，右侧两个图标按钮是「不进详情也能干的事」，
 * 所以必须 stopPropagation，否则点检测会顺手把抽屉也打开。
 */
export function AccountList({
  items,
  activityOf,
  checkingId,
  pendingOf,
  emptyText,
  onRecheck,
  onOpen,
  onSelect,
}: {
  items: Platform[]
  activityOf: (id: string) => AccountActivity
  checkingId: string | null
  pendingOf: (platform: Platform) => boolean
  emptyText: string
  onRecheck: (platform: Platform) => void
  onOpen: (platform: Platform) => void
  onSelect: (platform: Platform) => void
}) {
  if (!items.length) {
    return (
      <div className="px-4 py-14 text-center text-xs text-muted-foreground">{emptyText}</div>
    )
  }

  return (
    <table className="w-full table-fixed text-xs">
      <thead>
        <tr className="border-b text-[11px] text-muted-foreground">
          <th className="py-2 pl-3 text-left font-medium">账号</th>
          <th className="w-[84px] py-2 text-left font-medium">能力</th>
          <th className="w-[130px] py-2 text-left font-medium">登录状态</th>
          <th className="hidden w-[68px] py-2 pr-4 text-right font-medium lg:table-cell">近 7 天</th>
          <th className="hidden w-[132px] py-2 text-left font-medium lg:table-cell">最近动作</th>
          <th className="w-[96px] py-2 pr-3 text-right font-medium">操作</th>
        </tr>
      </thead>
      <tbody>
        {items.map(platform => {
          const activity = activityOf(platform.id)
          const pending = pendingOf(platform)
          return (
            <tr
              key={platform.id}
              onClick={() => onSelect(platform)}
              className={`group cursor-pointer border-b border-border/50 transition-colors last:border-0 hover:bg-muted/40 ${
                platform.adapted === false ? 'opacity-80' : ''
              }`}
            >
              <td className="py-2.5 pl-3">
                <div className="flex items-center gap-2.5">
                  <PlatformIcon platformId={platform.id} icon={platform.icon} name={platform.name} size={22} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className={`truncate font-medium ${platform.adapted === false ? 'text-muted-foreground' : ''}`}>
                    {platform.name}
                  </span>
                      {pending && (
                        <AlertTriangle className="h-3 w-3 flex-shrink-0 text-amber-500" aria-label="待处理" />
                      )}
                    </div>
                    <div className="truncate text-[10.5px] text-muted-foreground">
                      {platform.username || platform.id}
                    </div>
                  </div>
                </div>
              </td>

              <td className="py-2.5">
                <CapabilityTierBadge platform={platform} />
              </td>

              <td className="py-2.5">
                <AccountStatus platform={platform} />
              </td>

              <td className="hidden py-2.5 pr-4 text-right tabular-nums lg:table-cell">
                {activity.week > 0 ? (
                  <span className="font-medium">{activity.week}</span>
                ) : (
                  <span className="text-muted-foreground/50">0</span>
                )}
              </td>

              <td className="hidden py-2.5 lg:table-cell">
                {activity.lastAt ? (
                  <div className="min-w-0">
                    <div className="truncate text-[11px] text-muted-foreground">{formatRelative(activity.lastAt)}</div>
                    <div
                      className={`truncate text-[10.5px] ${
                        activity.lastOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                      }`}
                      title={activity.lastOk ? '发布成功' : activity.lastError || '失败'}
                    >
                      {activity.lastOk ? '发布成功' : activity.lastError || '失败'}
                    </div>
                  </div>
                ) : (
                  <span className="text-[11px] text-muted-foreground/50">—</span>
                )}
              </td>

              <td className="py-2.5 pr-3">
                <div className="flex items-center justify-end gap-0.5">
                  {platform.adapted === false ? (
                    platform.homepage ? (
                      <a
                        href={platform.homepage}
                        target="_blank"
                        rel="noreferrer"
                        title="打开平台后台（去注册 / 去登录）"
                        onClick={e => e.stopPropagation()}
                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : (
                      <span className="px-1 text-[10.5px] text-muted-foreground/60">仅登记</span>
                    )
                  ) : (
                    <>
                      <button
                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                        title="重新检测登录态"
                        onClick={e => {
                          e.stopPropagation()
                          onRecheck(platform)
                        }}
                        disabled={checkingId === platform.id}
                      >
                        {checkingId === platform.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        title={platform.authMode === 'public' ? '打开入口页' : '打开平台主页'}
                        onClick={e => {
                          e.stopPropagation()
                          onOpen(platform)
                        }}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
