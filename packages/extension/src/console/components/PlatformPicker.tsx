import { useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, LogIn, Lock, Video } from 'lucide-react'
import { getCatalogEntry, isLocalToolPlatform, listVideoPlatforms } from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { AuthPill, PlatformIcon, PublishCapability } from './PlatformBadge'
import {
  canAutoPublish,
  isAIPublishable,
  isPlatformUsable,
  isPublishable,
  splitPlatformsByMode,
} from '../lib/publish-flow'

/**
 * 平台选择器
 *
 * 两种模式看到的平台不一样，这是两个页签「行为不同」的第一层体现：
 * - 存为草稿：**全部平台**（31 个）都能收草稿，未登录的标出来，同步前先登录
 * - 立即发布：已登录 + 能自动发布（可直发 + AI 自动发布）的平台可选，
 *   第三层「词条平台」锁住 —— 它们没有文章编辑器，只能人工填写
 */
export function PlatformPicker() {
  const {
    platforms,
    selectedPlatforms,
    togglePlatform,
    openPlatform,
    loadingPlatforms,
    publishMode,
    setSelected,
    setNotice,
  } = useConsoleStore()

  const { selectable, locked } = splitPlatformsByMode(platforms, publishMode)
  const isPublishMode = publishMode === 'publish'
  // 发布模式下把「能自动发布」的两层拆开展示：可直发 / AI 自动发布
  const directCount = selectable.filter(isPublishable).length
  const aiCount = selectable.filter(isAIPublishable).length
  // 待检测的平台不列进「未登录」提示：它们不是没登录，只是还没测
  const unauthed = isPublishMode
    ? platforms.filter(
        platform =>
          !isPlatformUsable(platform) &&
          !isLocalToolPlatform(platform.id) &&
          canAutoPublish(platform)
      )
    : []

  /**
   * 视频发布清单（页面最下面一栏）
   *
   * 这些平台没有适配器，只做资产登记与跳转；小红书 / 哔哩哔哩是「图文已接、视频未接」。
   */
  const videoPlatforms = listVideoPlatforms()

  /** 「全选」下拉：按能力分类批量勾选，比一个个点快得多 */
  const [bulkOpen, setBulkOpen] = useState(false)

  const openBackend = (url?: string) => {
    if (!url) {
      setNotice({ kind: 'info', text: '这个平台还没有登记后台地址，请到平台官网搜索创作者中心' })
      return
    }
    chrome.tabs.create({ url }).catch(() => {})
  }
  if (!platforms.length) {
    return (
      <div className="uga-card p-6 text-sm text-muted-foreground">
        {loadingPlatforms ? '正在检测平台登录状态…' : '没有可用平台，请打开扩展弹窗完成初始化。'}
      </div>
    )
  }

  const selectAllSelectable = () => {
    setSelected(selectable.map(platform => platform.id))
  }


  /**
   * 内容形态筛选：图文 / 资讯
   *
   * 同一个平台既能发图文也能发资讯，但用户的本次内容形态是确定的：
   * 推广图文就别在资讯号上耗配额。形态以目录（catalog）为准，目录没登记的按全部处理。
   */
  const [kindFilter, setKindFilter] = useState<'all' | 'graphic' | 'news'>('all')
  const matchKind = (platform: { id: string }) => {
    if (kindFilter === 'all') return true
    const entry = getCatalogEntry(platform.id)
    if (!entry) return true
    return entry.contentType === kindFilter
  }
  const visibleSelectable = selectable.filter(matchKind)
  const visibleLocked = locked.filter(matchKind)

  /**
   * 批量勾选（下拉）的三个口径
   *
   * 顺序按「覆盖面从大到小」排：全部（存草稿）是默认项，最通用；
   * 再往下才是接口直发与 AI 自动发布这两个更窄的集合。
   */
  const bulkOptions = [
    {
      key: 'draft',
      label: '全部（存草稿）',
      count: visibleSelectable.length,
      isDefault: true,
      run: () => setSelected(visibleSelectable.map(p => p.id)),
    },
    {
      key: 'direct',
      label: '接口可直发',
      count: visibleSelectable.filter(isPublishable).length,
      isDefault: false,
      run: () => setSelected(visibleSelectable.filter(isPublishable).map(p => p.id)),
    },
    {
      key: 'ai',
      label: 'AI 自动发布',
      count: visibleSelectable.filter(isAIPublishable).length,
      isDefault: false,
      run: () => setSelected(visibleSelectable.filter(isAIPublishable).map(p => p.id)),
    },
  ]

  /** 形态筛选按钮：综合 / 图文 / 资讯 */
  const kindOptions = [
    { key: 'all' as const, label: '综合' },
    { key: 'graphic' as const, label: '图文' },
    { key: 'news' as const, label: '资讯' },
  ]

  return (
    <div className="space-y-4">
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* 批量勾选：下拉菜单（带箭头 = 可展开，与右侧形态按钮区分） */}
            {/* 全选做成下拉：按能力分层批量勾，比逐个点快得多 */}
            <div className="relative">
              <button
                className="flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs font-medium shadow-sm transition-colors hover:bg-muted"
                onClick={() => setBulkOpen(open => !open)}
                aria-haspopup="menu"
                aria-expanded={bulkOpen}
                title="按能力批量勾选平台"
              >
                批量勾选
                <ChevronDown className={`h-3 w-3 transition-transform ${bulkOpen ? 'rotate-180' : ''}`} />
              </button>
              {bulkOpen && (
                <>
                  {/* 点空白处收起 */}
                  <div className="fixed inset-0 z-10" onClick={() => setBulkOpen(false)} />
                  <div
                    role="menu"
                    className="absolute left-0 z-20 mt-1 w-56 overflow-hidden rounded-lg border bg-card p-1 shadow-lg"
                  >
                    {bulkOptions.map(option => (
                      <button
                        key={option.key}
                        role="menuitem"
                        disabled={option.count === 0}
                        onClick={() => {
                          option.run()
                          setBulkOpen(false)
                        }}
                        className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted disabled:opacity-40"
                      >
                        <span className="flex items-center gap-1.5">
                          {option.label}
                          {option.isDefault && (
                            <span className="rounded bg-emerald-50 px-1 py-0.5 text-[9.5px] font-normal text-emerald-700">
                              默认
                            </span>
                          )}
                        </span>
                        <span className="tabular-nums text-muted-foreground">{option.count}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            <button
              className="uga-btn-ghost px-2 py-1 text-xs"
              onClick={() => useConsoleStore.getState().deselectAll()}
            >
              清空
            </button>

            {/* 分隔：左边是「批量操作（下拉）」，右边是「形态筛选（按钮）」 */}
            <span className="h-4 w-px bg-border" aria-hidden />

            <div className="flex items-center gap-1" role="group" aria-label="内容形态筛选">
              {kindOptions.map(option => {
                const active = kindFilter === option.key
                return (
                  <button
                    key={option.key}
                    onClick={() => setKindFilter(option.key)}
                    aria-pressed={active}
                    className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                      active
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 shadow-[inset_0_1px_0_#fff]'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>

            <h3 className="flex items-center gap-2 text-sm font-medium">
              <span className="text-xs font-normal text-muted-foreground">{visibleSelectable.length} 个</span>
              {isPublishMode && (
                <span className="text-[11px] font-normal text-muted-foreground">
                  可直发 {directCount} · AI 自动发布 {aiCount}
                </span>
              )}
            </h3>
          </div>
        </div>

        {visibleSelectable.length === 0 ? (
          <div className="uga-card p-5 text-sm text-muted-foreground">
            {isPublishMode ? (
              <>
                还没有可自动发布的平台。去「<span className="text-foreground">账号</span>」页登录知乎、掘金、CSDN
                这类平台（可直发 + AI 自动发布共 25 个），或者切到「存为草稿」用全部平台。
              </>
            ) : (
              <>没有读取到平台列表，请打开扩展弹窗刷新一次再回来。</>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
            {visibleSelectable.map(platform => {
              const checked = selectedPlatforms.includes(platform.id)
              return (
                <button
                  key={platform.id}
                  onClick={() => togglePlatform(platform.id)}
                  title={platform.name}
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    checked ? 'border-primary/60 bg-primary/5' : 'bg-card hover:bg-muted/50'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border ${
                      checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border'
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                  <PlatformIcon platformId={platform.id} icon={platform.icon} name={platform.name} />
                  <span className="min-w-0 flex-1">
                    {/* 名称独占一行：字号抬到 15 后，和徽标挤一行会把「微信公众号」截成「微信…」 */}
                    <span className="block truncate text-sm">{platform.name}</span>
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span
                        className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground"
                        title={
                          platform.sourceType === 'cms'
                            ? platform.homepage
                            : platform.isAuthenticated
                              ? '已登录'
                              : platform.needsProbe
                                ? '登录态存在服务端 Session，发布时会开页确认'
                                : '未登录，同步前请先在浏览器登录该平台'
                        }
                      >
                        {platform.username ||
                          (platform.sourceType === 'cms'
                            ? platform.homepage
                            : platform.isAuthenticated
                              ? '已登录'
                              : platform.needsProbe
                                ? '待检测'
                                : '未登录')}
                      </span>
                      <PublishCapability platform={platform} compact />
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        )}

      </section>

      {isPublishMode && visibleLocked.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-medium">
            词条平台 · 只能存草稿
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">{visibleLocked.length} 个</span>
          </h3>
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
            {visibleLocked.map(platform => (
              <div
                key={platform.id}
                className="flex cursor-help items-start gap-2.5 rounded-lg border border-dashed bg-muted/30 px-3 py-2.5"
                title={platform.name}
                onClick={() =>
                  setNotice({
                    kind: 'info',
                    text: `${platform.name} 没有文章编辑器（词条 / 投稿 / 表单）：切到「存为草稿」同步，再人工填写提交`,
                  })
                }
              >
                <Lock className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground/60" />
                <PlatformIcon platformId={platform.id} icon={platform.icon} name={platform.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-muted-foreground">{platform.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground/70">
                      没有文章编辑器
                    </span>
                    <PublishCapability platform={platform} compact />
                  </span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {unauthed.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-medium">
            未登录
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">{unauthed.length} 个</span>
          </h3>
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
            {unauthed.map(platform => (
              <div
                key={platform.id}
                className="flex items-start gap-2.5 rounded-lg border border-dashed px-3 py-2.5"
                title={platform.name}
              >
                <PlatformIcon platformId={platform.id} icon={platform.icon} name={platform.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-muted-foreground">{platform.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground/70">
                      未检测到登录态
                    </span>
                    <button
                      className="uga-btn-ghost flex-shrink-0 px-2 py-1 text-xs"
                      onClick={() => openPlatform(platform)}
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      去登录
                    </button>
                  </span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 视频发布放整页最后：它只做登记与跳转，不该挡在正常发文流程前面 */}
      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-medium">
            <Video className="h-4 w-4 text-muted-foreground" />
            视频发布
            <span className="text-xs font-normal text-muted-foreground">{videoPlatforms.length} 个</span>
          </h3>
          <span className="text-[11px] text-muted-foreground">当前版本只做登记与跳转，不代上传</span>
        </div>
        <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
          {videoPlatforms.map(entry => (
            <button
              key={entry.id}
              onClick={() => openBackend(entry.siteUrl)}
              title={entry.note || '打开平台后台'}
              className="group flex items-center gap-2.5 rounded-lg border border-dashed bg-muted/20 px-3 py-2.5 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/40 dark:hover:border-emerald-800 dark:hover:bg-emerald-950/20"
            >
              <PlatformIcon platformId={entry.id} icon="" name={entry.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-muted-foreground">{entry.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground/70">
                  {entry.adapted ? '图文已接 · 视频未接' : '无适配 · 仅登记'}
                </span>
              </span>
              {/* 浅绿跳转按钮：图标代替文字，比灰色小箭头更容易看见 */}
              <span
                aria-hidden
                className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-600 transition-colors group-hover:border-emerald-300 group-hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
              >
                <ArrowUpRight className="h-4 w-4" />
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

export { AuthPill }
