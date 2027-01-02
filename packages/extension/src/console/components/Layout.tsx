import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Info, RefreshCw, Settings2, Sparkles, X } from 'lucide-react'
import { describeRouting, isLocalToolPlatform } from '@ugaeo/core'
import { Switch3D } from '../../components/switch-3d'
import { getAISettings, saveAISettings, type AISettings } from '../../lib/ai-settings'
import { openOfficialTokenPage } from '../../lib/official-site'
import { AISettingsDialog } from './AISettingsDialog'
import { KeyVaultRecoveryBanner } from './KeyVaultRecoveryBanner'
import { QuickStartGuide } from './QuickStartGuide'
import { UpdateNotice } from './UpdateNotice'
import { NAV } from '../lib/nav'
import { useConsoleStore } from '../lib/store'

/** 打开扩展弹窗：优先让后台开一个小窗口，失败时退到标签页，避免「点了没反应」 */
async function openExtensionPopup() {
  const manifest = chrome.runtime.getManifest() as { action?: { default_popup?: string } }
  const fallbackPath = manifest.action?.default_popup || 'src/popup/index.html'
  const fallbackUrl = /^https?:\/\//i.test(fallbackPath) ? fallbackPath : chrome.runtime.getURL(fallbackPath)
  try {
    const response = (await chrome.runtime.sendMessage({ type: 'OPEN_SYNC_PAGE' })) as
      | { success?: boolean; error?: string }
      | undefined
    if (response?.success) return
  } catch {
    // 后台不可用（例如扩展刚重载）时继续走兜底
  }
  await chrome.tabs.create({ url: fallbackUrl }).catch(() => {})
}

function TopBar() {
  const location = useLocation()
  const current =
    NAV.find(item => item.to === location.pathname) ||
    (location.pathname.startsWith('/project/')
      ? { label: '工作台', desc: '编辑、评审与导出发布' }
      : NAV[0])
  const { loadingPlatforms, checkingAll, refreshPlatforms } = useConsoleStore()
  const busy = loadingPlatforms || checkingAll

  return (
    <header className="uga-topbar">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-[10.5px] font-medium uppercase tracking-[0.18em] text-primary/80">
          <span className="inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
          UG·AEO 控制台
          <span className="text-muted-foreground/50">/</span>
          <span className="text-muted-foreground/80">{current.label}</span>
        </div>
        <h1 className="mt-1 truncate text-lg font-semibold tracking-tight">{current.label}</h1>
        <p className="truncate text-xs text-muted-foreground">{current.desc}</p>
      </div>
      <div className="flex flex-shrink-0 items-center gap-2">
        <UpdateNotice />
        <button
          className="uga-btn-secondary px-3 py-2 text-xs"
          onClick={() => refreshPlatforms(true)}
          disabled={busy}
          title="重新检测所有平台登录状态"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
          {busy ? '检测中' : '检测登录态'}
        </button>
        <button
          className="uga-btn-ghost px-3 py-2 text-xs"
          onClick={() => void openExtensionPopup()}
          title="打开扩展弹窗"
        >
          <Settings2 className="h-3.5 w-3.5" />
          扩展弹窗
        </button>
      </div>
    </header>
  )
}

function NoticeBar() {
  const { notice, setNotice } = useConsoleStore()

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), notice.kind === 'error' ? 8000 : 5000)
    return () => clearTimeout(timer)
  }, [notice, setNotice])

  if (!notice) return null

  const tone =
    notice.kind === 'ok'
      ? 'border-emerald-200/80 bg-emerald-50/95 text-emerald-800 shadow-[0_16px_36px_-22px_rgba(5,150,105,0.55)]'
      : notice.kind === 'error'
        ? 'border-rose-200/80 bg-rose-50/95 text-rose-700 shadow-[0_16px_36px_-22px_rgba(225,29,72,0.5)]'
        : 'border-sky-200/80 bg-sky-50/95 text-sky-800 shadow-[0_16px_36px_-22px_rgba(2,132,199,0.5)]'

  const Icon = notice.kind === 'ok' ? CheckCircle2 : notice.kind === 'error' ? AlertTriangle : Info

  return (
    <div className="pointer-events-none fixed right-6 top-5 z-50 w-[min(420px,calc(100vw-3rem))]">
      <div
        className={`pointer-events-auto flex items-start gap-2 rounded-2xl border px-3.5 py-3 text-xs backdrop-blur ${tone}`}
        role="status"
      >
        <Icon className="mt-0.5 h-4 w-4 flex-shrink-0" />
        <span className="min-w-0 flex-1 leading-relaxed">{notice.text}</span>
        <button onClick={() => setNotice(null)} className="opacity-60 transition-opacity hover:opacity-100" aria-label="关闭提示">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

/**
 * 侧边栏上的 AI 总开关
 *
 * 需求是「把 AI 功能的开关直接做到菜单里」：不用先进某一页翻设置，
 * 在左侧就能看到当前状态并一键开关。真正配置官方鱼骨API/Key 在设置或 AI 创作页。
 */
function AIStatusCard() {
  const [settings, setSettings] = useState<AISettings | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  useEffect(() => {
    getAISettings().then(setSettings).catch(() => {})
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes.aiSettings) {
        const next = changes.aiSettings.newValue as AISettings | undefined
        if (next) setSettings(prev => (prev ? { ...prev, ...next } : next))
      }
    }
    chrome.storage.onChanged.addListener(onChanged)
    return () => chrome.storage.onChanged.removeListener(onChanged)
  }, [])

  const enabled = settings?.enabled ?? false
  // 与后台路由同一口径：手动选过就用手动模型，否则按当前档位默认（均衡 deepseek-v4-pro + 豆包 Seedream 5.5）
  const routing = settings
    ? describeRouting(settings.modelTier, null, { chat: settings.models, image: settings.imageModels })
    : null
  const textModel = settings?.manualModel?.trim() || routing?.standard || ''
  const imageModel = settings?.imageModel?.trim() || routing?.image || ''
  const ready = enabled && !!settings?.apiKey?.trim() && !!textModel && !!imageModel

  const toggle = () => {
    const next = !enabled
    setSettings(prev => (prev ? { ...prev, enabled: next } : prev))
    saveAISettings({ enabled: next }).catch(() => {})
    // 还没填 Key 才打开官方取 Key 页；已配置则不打扰
    if (next && !settings?.apiKey?.trim()) openOfficialTokenPage()
  }

  return (
    <>
      <div className="uga-sidebar-card mx-3 mb-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-accent text-primary">
              <Sparkles className={`h-3 w-3 ${ready ? 'text-primary' : 'text-muted-foreground/70'}`} />
            </span>
            AI 能力
          </span>
          <Switch3D
            checked={enabled}
            onChange={toggle}
            label="启用 AI 能力"
            size="sm"
          />
        </div>

        {ready ? (
          <div className="mt-2 flex items-start gap-1">
            <div className="min-w-0 flex-1 space-y-1 text-[10.5px] text-muted-foreground">
              <span className="flex items-center gap-1.5 truncate" title={textModel}>
                <span className="h-1 w-1 rounded-full bg-emerald-500" />
                文本 · {textModel}
              </span>
              <span className="flex items-center gap-1.5 truncate" title={imageModel || '未选生图模型'}>
                <span className={`h-1 w-1 rounded-full ${imageModel ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
                生图 · {imageModel || '未选'}
              </span>
            </div>
            <button
              onClick={() => setDialogOpen(true)}
              className="flex-shrink-0 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title="调整模型"
            >
              <Settings2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <>
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
              {enabled ? '还差 API Key 或模型，补全后即可使用' : '接入官方鱼骨API后可用一键成稿、改写与配图'}
            </p>
            {/* 这里是控制台里唯一的配置入口，做成实心按钮，别再藏成一行小字 */}
            <button
              onClick={() => setDialogOpen(true)}
              className="uga-btn-primary mt-2 w-full justify-center px-2 py-1.5 text-[11.5px] font-medium"
            >
              <Settings2 className="h-3.5 w-3.5" />
              去配置 AI
            </button>
          </>
        )}
      </div>

      <AISettingsDialog open={dialogOpen} onClose={() => setDialogOpen(false)} />
    </>
  )
}

export function Layout({ children }: { children: React.ReactNode }) {
  // CMS 站点没有「登录态」概念；本地工具（Markdown 压缩包）也不是平台，都不进分母
  const platformCount = useConsoleStore(
    state => state.platforms.filter(p => p.sourceType !== 'cms' && !isLocalToolPlatform(p.id)).length
  )
  const authedCount = useConsoleStore(
    state =>
      state.platforms.filter(p => p.sourceType !== 'cms' && p.isAuthenticated && !isLocalToolPlatform(p.id)).length
  )

  return (
    <div className="flex h-full">
      <aside className="uga-sidebar flex w-[264px] flex-shrink-0 flex-col">
        <div className="flex items-center gap-3 px-5 pb-5 pt-6">
          <div className="relative">
            <img src="/assets/icon-48.png" alt="UG·AEO" className="h-10 w-10 rounded-2xl shadow-md ring-1 ring-black/5" />
            <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold tracking-tight text-foreground">UG·AEO鱼骨器</div>
            <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground">多平台创作分发递归增长链</div>
          </div>
        </div>

        <div className="px-5 pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground/70">工作区</div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3">
          {NAV.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `group relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors duration-200 ${
                  isActive
                    ? 'bg-card text-[hsl(211_80%_30%)] shadow-sm ring-1 ring-[hsl(204_90%_42%_/_0.18)]'
                    : 'text-muted-foreground hover:bg-white/70 hover:text-foreground'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-gradient-to-b from-primary to-skydeep transition-opacity ${
                      isActive ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                  <span
                    className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg transition-colors ${
                      isActive
                        ? 'bg-gradient-to-br from-primary to-skydeep text-white shadow-sm'
                        : 'bg-white/60 text-muted-foreground group-hover:bg-white group-hover:text-foreground'
                    }`}
                  >
                    <item.icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="mt-3 space-y-2.5">
          <AIStatusCard />

          <QuickStartGuide />

          <div className="uga-sidebar-card mx-3 mb-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] text-muted-foreground">登录状态</span>
              <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium tabular-nums text-primary">
                {authedCount}/{platformCount}
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-primary/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-primary to-skydeep transition-all"
                style={{ width: `${platformCount ? (authedCount / platformCount) * 100 : 0}%` }}
              />
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">
              状态由各平台 Cookie 实测得出，不读取浏览器登录缓存。
            </p>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <KeyVaultRecoveryBanner />
        <NoticeBar />
        <main className="flex-1 overflow-y-auto px-8 py-7">
          {/* 用 flex 撑满高度：AI 对话这类需要垂直居中的页面才有确定的可用高度 */}
          <div className="mx-auto flex min-h-full w-full max-w-[1320px] flex-col">{children}</div>
        </main>
      </div>
    </div>
  )
}
