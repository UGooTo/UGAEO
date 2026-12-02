import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react'
import {
  ACCOUNT_CATEGORY_LABEL,
  CAPABILITY_TIER_HINT,
  CAPABILITY_TIER_LABEL,
  getPlatformProfile,
  getPlatformRule,
  resolveAccountCategory,
  resolveCapabilityTier,
} from '@ugaeo/core'
import { PlatformIcon } from '../../../components/platform-icon'
import { AccountStatus } from '../../components/PlatformBadge'
import { formatDate, formatRelative, loginHint } from '../../lib/format'
import type { AccountActivity, AccountLogEntry, Platform } from './types'

type Tab = 'overview' | 'auth' | 'capabilities' | 'logs'

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'overview', label: '概览' },
  { key: 'auth', label: '凭证与安全' },
  { key: 'capabilities', label: '能力与限制' },
  { key: 'logs', label: '发布日志' },
]

const DAY = 24 * 60 * 60 * 1000

function last7Days(logs: AccountLogEntry[]) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const base = today.getTime()
  return Array.from({ length: 7 }, (_, i) => {
    const start = base - (6 - i) * DAY
    const end = start + DAY
    return {
      label: String(new Date(start).getDate()),
      count: logs.filter(l => l.ok && l.at >= start && l.at < end).length,
    }
  })
}

/**
 * 账号详情抽屉
 *
 * 四个 Tab 按「看什么 → 怎么登录 → 能做什么 → 做过什么」排。
 * 凭证页只展示状态，**任何情况下都不渲染 Cookie / Token 原文**：
 * 扩展是本地运行的，把凭证打到界面上等于给录屏、截图、远程协助开了后门。
 */
export function AccountDrawer({
  platform,
  activity,
  logs,
  checking,
  defaultTab = 'overview',
  onClose,
  onRecheck,
  onOpen,
}: {
  platform: Platform
  activity: AccountActivity
  logs: AccountLogEntry[]
  checking: boolean
  /** 打开时停在哪一页（默认概览；单测与预览会指定其它页） */
  defaultTab?: Tab
  onClose: () => void
  onRecheck: () => void
  onOpen: () => void
}) {
  const [tab, setTab] = useState<Tab>(defaultTab)

  const category = resolveAccountCategory(platform)
  const tier = resolveCapabilityTier(platform)
  const rule = getPlatformRule(platform.id)
  const profile = getPlatformProfile(platform.id)
  const week = useMemo(() => last7Days(logs), [logs])
  const peak = Math.max(1, ...week.map(d => d.count))

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${platform.name} 账号详情`}
        className="relative flex h-full w-full max-w-[460px] flex-col border-l bg-background shadow-2xl"
      >
        <header className="flex items-start gap-3 border-b px-5 py-4">
          <PlatformIcon platformId={platform.id} icon={platform.icon} name={platform.name} size={36} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold">{platform.name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <AccountStatus platform={platform} />
              <span className="text-[10.5px] text-muted-foreground">{ACCOUNT_CATEGORY_LABEL[category]}</span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <nav className="flex gap-1 border-b px-3 pt-2">
          {TABS.map(t => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`relative rounded-t-md px-2.5 pb-2 pt-1 text-[11px] transition-colors ${
                tab === t.key
                  ? 'font-medium text-foreground after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <InfoCell label="内容形态" value={ACCOUNT_CATEGORY_LABEL[category]} />
                <InfoCell
                  label="接入能力"
                  value={CAPABILITY_TIER_LABEL[tier]}
                  hint={CAPABILITY_TIER_HINT[tier]}
                />
                <InfoCell label="今日已发" value={String(activity.today)} />
                <InfoCell label="近 7 天" value={`${activity.week} 次成功`} />
              </div>

              <section>
                <p className="mb-2 text-[11px] font-medium text-muted-foreground">近 7 天发布</p>
                <div className="flex h-20 items-stretch gap-1.5">
                  {week.map(d => (
                    <div key={d.label} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                      <div className="flex w-full flex-1 items-end">
                        <div
                          className={`mx-auto w-full max-w-[26px] rounded-t-sm ${
                            d.count > 0 ? 'bg-primary/70' : 'bg-muted'
                          }`}
                          style={{ height: `${Math.max(d.count > 0 ? 8 : 4, (d.count / peak) * 88)}%` }}
                        />
                      </div>
                      <span className="text-[9.5px] tabular-nums text-muted-foreground">{d.label}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-lg bg-muted/40 p-3">
                <p className="text-[11px] text-muted-foreground">最近动作</p>
                {activity.lastAt ? (
                  <>
                    <p className="mt-1 text-xs">{formatDate(activity.lastAt)}</p>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {activity.lastTitle}
                    </p>
                    <p
                      className={`mt-1 text-[11px] ${
                        activity.lastOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                      }`}
                    >
                      {activity.lastOk ? '发布成功' : activity.lastError || '发布失败'}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-[11px] text-muted-foreground">还没有发布记录</p>
                )}
              </section>
            </div>
          )}

          {tab === 'auth' && platform.adapted === false && (
            <div className="space-y-4">
              <div className="flex items-start gap-2 rounded-lg bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
                <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                <div>
                  <p>这个平台还没有适配器，登录态无法检测，也不参与自动发布。</p>
                  <p className="mt-1">当前只做资产登记：记下你有这个号，发布与效果数据需要手动维护。</p>
                </div>
              </div>
              {platform.homepage && (
                <a
                  href={platform.homepage}
                  target="_blank"
                  rel="noreferrer"
                  className="uga-btn-primary w-full text-xs"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  打开平台后台
                </a>
              )}
            </div>
          )}

          {tab === 'auth' && platform.adapted !== false && (
            <div className="space-y-4">
              <div className="rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium">当前状态</span>
                  <AccountStatus platform={platform} />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>登录方式</span>
                  <span>{platform.authMode === 'public' ? '公开投稿页，无需登录' : '浏览器 Cookie 会话'}</span>
                </div>
              </div>

              {platform.error && (
                <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                  <span className="break-words">{platform.error}</span>
                </div>
              )}

              <div className="flex items-start gap-2 rounded-lg bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
                <Lock className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                <div>
                  <p>
                    凭证只存在本机浏览器，控制台<strong className="font-medium text-foreground">不会</strong>
                    展示 Cookie 或 Token 原文。
                  </p>
                  <p className="mt-1">
                    登录态在平台服务端校验：需要重新确认时，点「重新检测」会临时打开该平台后台页，
                    读取完立刻关闭。
                  </p>
                </div>
              </div>

              {!platform.isAuthenticated && !platform.needsProbe && (
                <p className="rounded-lg border border-dashed p-3 text-[11px] leading-relaxed text-muted-foreground">
                  {loginHint(platform.name)}
                </p>
              )}

              <div className="flex gap-2">
                <button className="uga-btn-secondary flex-1 text-xs" onClick={onRecheck} disabled={checking}>
                  {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  重新检测
                </button>
                <button className="uga-btn-primary flex-1 text-xs" onClick={onOpen}>
                  <ExternalLink className="h-3.5 w-3.5" />
                  {platform.authMode === 'public' ? '打开入口页' : platform.isAuthenticated ? '打开主页' : '去登录'}
                </button>
              </div>
            </div>
          )}

          {tab === 'capabilities' && (
            <div className="space-y-4">
              <div className="rounded-lg border p-3">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                  <span className="text-xs font-medium">{CAPABILITY_TIER_LABEL[tier]}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{CAPABILITY_TIER_HINT[tier]}</p>
              </div>

              <section>
                <p className="mb-2 text-[11px] font-medium text-muted-foreground">平台硬限制</p>
                <dl className="divide-y rounded-lg border text-[11px]">
                  <RuleRow label="标题上限" value={rule.titleMax ? `${rule.titleMax} 字` : '未限制（按平台实际校验）'} />
                  {rule.titleIdeal && (
                    <RuleRow label="建议标题长度" value={`${rule.titleIdeal[0]}–${rule.titleIdeal[1]} 字`} />
                  )}
                  <RuleRow label="摘要上限" value={rule.summaryMax ? `${rule.summaryMax} 字` : '未限制'} />
                  <RuleRow label="标签个数" value={rule.tagsMax ? `${rule.tagsMax} 个` : '未限制'} />
                  <RuleRow label="正文需配图" value={rule.needImage ? '必须' : '不强制'} />
                  <RuleRow label="标题栏" value={rule.titleInBody ? '无独立标题，并入正文开头' : '独立标题栏'} />
                </dl>
              </section>

              {!!rule.preconditions?.length && (
                <section>
                  <p className="mb-2 text-[11px] font-medium text-muted-foreground">发布前需人工准备</p>
                  <ul className="space-y-1">
                    {rule.preconditions.map(p => (
                      <li key={p} className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
                        <Info className="mt-0.5 h-3 w-3 flex-shrink-0" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {profile.note && (
                <p className="rounded-lg bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
                  {profile.note}
                </p>
              )}
            </div>
          )}

          {tab === 'logs' && (
            <div className="space-y-2">
              {logs.length === 0 && (
                <div className="py-10 text-center text-[11px] text-muted-foreground">这个平台还没有发布记录</div>
              )}
              {logs.map((log, i) => (
                <div key={`${log.at}-${i}`} className="rounded-lg border p-2.5">
                  <div className="flex items-start gap-2">
                    {log.ok ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-emerald-500" />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-red-500" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium">{log.title}</p>
                      <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                        {formatDate(log.at)} · {formatRelative(log.at)}
                      </p>
                      {!log.ok && (log.error || log.message) && (
                        <p className="mt-1 break-words text-[10.5px] text-red-500">{log.error || log.message}</p>
                      )}
                    </div>
                    {log.postUrl && (
                      <a
                        href={log.postUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex-shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-primary"
                        title="打开这篇文章"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}

function InfoCell({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border p-2.5" title={hint}>
      <p className="text-[10.5px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-xs font-medium">{value}</p>
    </div>
  )
}

function RuleRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate text-right">{value}</dd>
    </div>
  )
}
