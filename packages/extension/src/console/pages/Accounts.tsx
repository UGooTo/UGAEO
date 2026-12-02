import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckCircle2,
  Eye,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react'
import {
  buildAccountActivity,
  buildAccountLog,
  buildCategoryCounts,
  buildTierCounts,
  filterAccounts,
  isAccountPending,
  listRegistryPlatforms,
  sortAccounts,
  resolveAccountCategory,
  type AccountActivity,
  type AuthFilter,
  type CapabilityTier,
} from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { formatRelative } from '../lib/format'
import { AccountSidebar, type SidebarKey } from './accounts/AccountSidebar'
import { AccountList } from './accounts/AccountList'
import { AccountDrawer } from './accounts/AccountDrawer'
import type { Platform } from './accounts/types'

const EMPTY_ACTIVITY: AccountActivity = { today: 0, week: 0 }

/**
 * 账号管理
 *
 * 版面分两层：左边目录按**内容形态**分（图文 / 资讯 / 词条），右边是一张台账表。
 * 「能不能自动发」不再是分组，而是列表里的能力徽标 —— 同一个平台既是图文又能直发，
 * 拿能力当目录会让人在两个组里都找一遍。
 *
 * 页面只做两件事：看资产、做单点操作（检测 / 打开）。批量下发与排期在「同步」页，
 * AI 模型配置在「AI 创作」，都不往这张表里塞。
 */
export function AccountsPage() {
  const {
    platforms,
    cmsAccounts,
    history,
    lastCheckedAt,
    checkingAll,
    checkingId,
    refreshPlatforms,
    recheckOne,
    probePending,
    openPlatform,
    deleteCmsAccount,
    testCmsConnection,
    setNotice,
  } = useConsoleStore()

  const [side, setSide] = useState<SidebarKey>('all')
  const [tier, setTier] = useState<'all' | CapabilityTier>('all')
  const [auth, setAuth] = useState<AuthFilter>('all')
  const [keyword, setKeyword] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<Record<string, { success: boolean; message?: string }>>({})

  // 本地工具（Markdown 压缩包）没有账号概念，不进台账
  const adaptedPlatforms = useMemo(
    () => platforms.filter(p => p.sourceType !== 'cms' && resolveAccountCategory(p) !== 'tool'),
    [platforms],
  )

  /**
   * 未适配平台（视频类为主）以「仅登记」身份进台账
   *
   * 它们没有适配器，登录态也测不了，所以 isAuthenticated 恒为 false、
   * 不进「待处理」、不参与发布。放进来的目的是让账号资产与规划口径一致：
   * 台账一眼能看出「这个平台我有号，但工具还发不了」。
   */
  const registryRows = useMemo<Platform[]>(
    () =>
      listRegistryPlatforms().map(entry => ({
        id: entry.id,
        name: entry.name,
        icon: '',
        homepage: entry.siteUrl || '',
        isAuthenticated: false,
        sourceType: 'dsl' as const,
        adapted: false,
        siteUrl: entry.siteUrl,
        capabilities: [],
      })),
    [],
  )

  const accounts = useMemo(() => [...adaptedPlatforms, ...registryRows], [adaptedPlatforms, registryRows])

  const activityOf = useMemo(() => {
    const map = new Map<string, AccountActivity>()
    for (const p of accounts) map.set(p.id, buildAccountActivity(history, p.id))
    return (id: string) => map.get(id) || EMPTY_ACTIVITY
  }, [accounts, history])

  const counts = useMemo(() => buildCategoryCounts(accounts, activityOf), [accounts, activityOf])
  const tierCounts = useMemo(() => buildTierCounts(accounts), [accounts])

  const authedCount = adaptedPlatforms.filter(p => p.isAuthenticated).length
  const publicCount = adaptedPlatforms.filter(p => p.authMode === 'public').length
  const registryCount = registryRows.length

  const list = useMemo(() => {
    const filtered = filterAccounts(
      accounts,
      {
        category: side === 'pending' ? 'all' : side,
        tier,
        auth: side === 'pending' ? 'pending' : auth,
        keyword,
      },
      activityOf,
    )
    return sortAccounts(filtered)
  }, [accounts, side, tier, auth, keyword, activityOf])

  const selected = accounts.find(p => p.id === selectedId) || null
  const selectedLogs = useMemo(
    () => (selected ? buildAccountLog(history, selected.id) : []),
    [history, selected],
  )

  // 用户去别的标签页登录完切回来时，自动重测一次还在「未登录」的平台
  const lastFocusCheck = useRef(0)
  const hasUnauthed = accounts.some(p => !p.isAuthenticated && !p.needsProbe)
  const pendingProbes = accounts.filter(p => p.needsProbe === true)
  useEffect(() => {
    const onFocus = () => {
      if (document.hidden || !hasUnauthed) return
      if (Date.now() - lastFocusCheck.current < 10_000) return
      lastFocusCheck.current = Date.now()
      refreshPlatforms(true).catch(() => {})
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [hasUnauthed, refreshPlatforms])

  const runCmsTest = async (id: string) => {
    setTestingId(id)
    const result = await testCmsConnection(id)
    setTestResult(prev => ({ ...prev, [id]: result }))
    setTestingId(null)
    setNotice({
      kind: result.success ? 'ok' : 'error',
      text: result.success ? '站点连接正常' : `连接失败：${result.message || '未知错误'}`,
    })
  }

  const handleOpen = (platform: Platform) => openPlatform(platform)

  const handleRecheck = async (platform: Platform) => {
    await recheckOne(platform.id)
  }

  return (
    <div className="flex gap-5">
      <AccountSidebar
        value={side}
        counts={counts}
        onChange={next => {
          setSide(next)
          if (next !== 'pending') setAuth('all')
        }}
      />

      <div className="min-w-0 flex-1 space-y-4">
        <section className="uga-card p-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex items-baseline gap-1.5 text-sm">
              <span className="font-medium">{authedCount}</span>
              <span className="text-muted-foreground">
                / {adaptedPlatforms.length} 个平台可用
                {publicCount > 0 && <span className="text-muted-foreground/70">（含 {publicCount} 个无需登录）</span>}
                {registryCount > 0 && (
                  <span className="text-muted-foreground/70"> · {registryCount} 个仅登记</span>
                )}
              </span>
            </div>
            <span className="text-[11px] text-muted-foreground">
              {lastCheckedAt ? `上次检测 ${formatRelative(lastCheckedAt)}` : '本次会话尚未检测'}
            </span>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div className="relative">
                <input
                  className="uga-input h-8 w-44 py-0 text-xs"
                  placeholder="搜索平台 / 账号"
                  value={keyword}
                  onChange={e => setKeyword(e.target.value)}
                />
              </div>

              <select
                className="uga-input h-8 w-[112px] py-0 text-xs"
                value={tier}
                onChange={e => setTier(e.target.value as 'all' | CapabilityTier)}
                title="按接入能力筛选"
              >
                <option value="all">全部能力</option>
                <option value="L1">L1 直发 · {tierCounts.L1}</option>
                <option value="L2">L2 AI · {tierCounts.L2}</option>
                <option value="L3">L3 人工 · {tierCounts.L3}</option>
                <option value="L4">L4 仅登记 · {tierCounts.L4}</option>
              </select>

              <select
                className="uga-input h-8 w-[104px] py-0 text-xs"
                value={auth}
                onChange={e => setAuth(e.target.value as AuthFilter)}
                disabled={side === 'pending'}
                title={side === 'pending' ? '当前目录已按待处理筛选' : '按登录状态筛选'}
              >
                <option value="all">全部状态</option>
                <option value="authed">已登录</option>
                <option value="unauthed">未登录</option>
                <option value="public">无需登录</option>
              </select>

              {pendingProbes.length > 0 && (
                <button
                  className="uga-btn-secondary h-8 text-xs"
                  onClick={() => probePending()}
                  disabled={checkingAll}
                  title="这些平台的登录态只能开页实测，会依次打开后台标签页并自动关闭"
                >
                  {checkingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                  实测 {pendingProbes.length} 个
                </button>
              )}

              <button
                className="uga-btn-primary h-8 text-xs"
                onClick={() => refreshPlatforms(true)}
                disabled={checkingAll}
              >
                {checkingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                全部重新检测
              </button>
            </div>
          </div>

          <p className="mt-2 text-[11px] text-muted-foreground">
            {side === 'pending'
              ? '这里只收「本来能用、现在出问题」的账号：待实测、已登录但报错、最近一次发布失败。'
              : '点任意一行看详情：能力与限制、凭证状态、发布日志都在抽屉里。'}
          </p>
        </section>

        <section className="uga-card overflow-hidden">
          <AccountList
            items={list}
            activityOf={activityOf}
            checkingId={checkingId}
            pendingOf={p => isAccountPending(p, activityOf(p.id))}
            emptyText={
              accounts.length === 0
                ? '还没有可管理的平台账号'
                : keyword || tier !== 'all' || auth !== 'all' || side !== 'all'
                  ? '没有匹配的账号，换个条件试试'
                  : '这个目录下还没有账号'
            }
            onRecheck={handleRecheck}
            onOpen={handleOpen}
            onSelect={p => setSelectedId(p.id)}
          />
        </section>

        <section className="uga-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-medium">自建站点</h2>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                账号密码只保存在浏览器本地，控制台通过扩展后台调用站点接口验证
              </p>
            </div>
            <button
              className="uga-btn-secondary"
              onClick={() => chrome.runtime.sendMessage({ type: 'OPEN_SYNC_PAGE', path: '/accounts' }).catch(() => {})}
            >
              <Plus className="h-4 w-4" /> 添加站点
            </button>
          </div>

          {cmsAccounts.length === 0 ? (
            <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              还没有自建站点，支持 WordPress / Typecho / MetaWeblog
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
              {cmsAccounts.map(account => {
                const result = testResult[account.id]
                return (
                  <div key={account.id} className="rounded-lg border p-4">
                    <div className="flex items-start gap-2">
                      <Globe className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{account.name}</div>
                        <a
                          href={account.url}
                          target="_blank"
                          rel="noreferrer"
                          className="block truncate text-[11px] text-muted-foreground hover:underline"
                        >
                          {account.url}
                        </a>
                        <div className="mt-1 text-[11px] text-muted-foreground">
                          {account.type} · {account.username || '未记录用户名'}
                        </div>
                      </div>
                    </div>

                    {result && (
                      <div
                        className={`mt-2 flex items-center gap-1 text-[11px] ${
                          result.success ? 'text-green-600 dark:text-green-400' : 'text-red-500'
                        }`}
                      >
                        {result.success ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                        {result.success ? '连接正常' : result.message}
                      </div>
                    )}

                    <div className="mt-3 flex gap-1">
                      <button
                        className="uga-btn-secondary px-2 py-1 text-xs"
                        onClick={() => runCmsTest(account.id)}
                        disabled={testingId === account.id}
                      >
                        {testingId === account.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        测试连接
                      </button>
                      <button
                        className="uga-btn-ghost px-2 py-1 text-xs text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                        onClick={() => deleteCmsAccount(account.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> 删除
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {selected && (
        <AccountDrawer
          platform={selected}
          activity={activityOf(selected.id)}
          logs={selectedLogs}
          checking={checkingId === selected.id}
          onClose={() => setSelectedId(null)}
          onRecheck={() => handleRecheck(selected)}
          onOpen={() => handleOpen(selected)}
        />
      )}
    </div>
  )
}
