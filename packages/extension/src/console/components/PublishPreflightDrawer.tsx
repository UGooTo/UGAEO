import { useMemo } from 'react'
import { AlertTriangle, CheckCircle2, Copy, FileArchive, Loader2, LogIn, Sparkles, X } from 'lucide-react'
import type { ContentProject } from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { runPreflight } from '../../lib/content/preflight-service'

interface Props {
  open: boolean
  project: ContentProject
  platformIds: string[]
  aiReady: boolean
  busy: boolean
  onClose: () => void
  onPublish: (mode: 'draft' | 'publish', platformIds: string[]) => void
  onGenerateCards?: () => void
  /** 图文未接入的平台：导出 PNG 图片包 + 文案兜底 */
  onExportPack?: () => void
}

/**
 * 发布预检抽屉（M4）
 *
 * 点击「发布」先看这张表：能发哪些、哪些要先去登录、哪些平台不支持图文卡片，
 * 内容侧的问题（缺卡片图 / AI 未配置 / 标题过长）在这里就提醒，不会等点完才炸。
 */
export function PublishPreflightDrawer({
  open,
  project,
  platformIds,
  aiReady,
  busy,
  onClose,
  onPublish,
  onGenerateCards,
  onExportPack,
}: Props) {
  const platforms = useConsoleStore(s => s.platforms)
  const refreshPlatforms = useConsoleStore(s => s.refreshPlatforms)
  const setNotice = useConsoleStore(s => s.setNotice)

  const preflight = useMemo(
    () =>
      runPreflight(
        { type: project.type, title: project.title, summary: project.summary, master: project.master },
        platforms,
        platformIds,
        'publish',
        aiReady
      ),
    [platforms, platformIds, project, aiReady]
  )

  if (!open) return null
  const readyIds = preflight.ready.map(item => item.id)

  // v5.3C：图文兜底——复制标题 + 正文 + 话题（与导出图片包里的 caption.txt 同源）
  const copyImageTextCaption = async () => {
    const draft = project.master.imageText
    if (!draft) {
      setNotice({ kind: 'error', text: '这篇图文还没有文案可复制' })
      return
    }
    const text = [
      draft.title || project.title || '',
      '',
      draft.caption || '',
      draft.tags.length ? `
${draft.tags.map(tag => `#${tag.replace(/^#+/, '')}`).join(' ')}` : '',
    ]
      .join('\n')
      .trim()
    if (!text) {
      setNotice({ kind: 'error', text: '这篇图文还没有文案可复制' })
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      setNotice({ kind: 'ok', text: '已复制标题 + 文案 + 话题标签，去平台手动上传时直接粘贴' })
    } catch {
      setNotice({ kind: 'error', text: '浏览器未允许写剪贴板，请在工作台「内容与页面」里手动复制文案' })
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-[420px] flex-col bg-background shadow-xl"
        onClick={event => event.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold">发布预检</h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              将发布到 {preflight.summary.ready} 个平台
              {preflight.summary.blocked ? `，${preflight.summary.blocked} 个需要处理` : ''}
            </p>
          </div>
          <button className="uga-btn-ghost p-1.5" onClick={onClose} title="关闭">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {preflight.blocked.length > 0 && (
            <section>
              <h3 className="mb-1.5 flex items-center gap-1.5 font-medium text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5" /> 暂时不能发（{preflight.blocked.length}）
              </h3>
              <div className="space-y-1.5">
                {preflight.blocked.map(item => (
                  <div key={item.id} className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/50 p-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{item.name}</p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{item.message}</p>
                    </div>
                    {item.reason === 'login' && (
                      <button
                        className="uga-btn-secondary flex-shrink-0 px-2 py-1 text-[11px]"
                        onClick={() => {
                          if (item.homepage) {
                            try {
                              chrome.tabs.create({ url: item.homepage }).catch(() => {})
                            } catch {
                              // ignore
                            }
                          }
                          refreshPlatforms(true).catch(() => {})
                        }}
                      >
                        <LogIn className="h-3 w-3" /> 去登录
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {preflight.manualFallback.length > 0 && (
            <section className="rounded-2xl border border-primary/25 bg-accent/40 p-3">
              <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[hsl(211_80%_30%)]">
                <FileArchive className="h-3.5 w-3.5" /> 图文兜底发布（手动上传）
              </h3>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                以下平台暂不支持图文一键发布，请用兜底流程：
                <span className="font-medium text-foreground">导出 PNG 图片包 → 复制文案 → 到平台手动上传</span>。
                导出包与复制的文案同源，01.png、02.png… 页序与工作台预览一致。
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {preflight.manualFallback.map(item => (
                  <span key={item.id} className="rounded-md border bg-card px-2 py-0.5 text-[10.5px] text-muted-foreground" title={item.message}>
                    {item.name}
                  </span>
                ))}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <button className="uga-btn-secondary px-2.5 py-1.5 text-[11px]" onClick={() => void copyImageTextCaption()}>
                  <Copy className="h-3.5 w-3.5" /> 复制文案与话题
                </button>
                {onExportPack && (
                  <button className="uga-btn-secondary px-2.5 py-1.5 text-[11px]" onClick={onExportPack}>
                    <FileArchive className="h-3.5 w-3.5" /> 导出 PNG 图片包
                  </button>
                )}
              </div>
            </section>
          )}

          {preflight.warnings.length > 0 && (
            <section>
              <h3 className="mb-1.5 font-medium text-amber-700">提醒（{preflight.warnings.length}）</h3>
              <ul className="space-y-1.5">
                {preflight.warnings.map(warning => (
                  <li key={warning.id} className="flex items-start gap-2 rounded-lg border p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                    <span className="flex-1">{warning.message}</span>
                    {warning.fix === 'generate_cards' && onGenerateCards && (
                      <button className="flex-shrink-0 text-primary hover:underline" onClick={onGenerateCards}>
                        生成卡片图
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h3 className="mb-1.5 flex items-center gap-1.5 font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" /> 可以发布（{preflight.ready.length}）
            </h3>
            {preflight.ready.length === 0 ? (
              <p className="rounded-lg border border-dashed p-3 text-[11px] leading-relaxed text-muted-foreground">
                当前没有可发布的平台。先到「设置 → 平台账号」登录平台，或者在内容工作台换一个平台组。
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {preflight.ready.map(item => (
                  <span
                    key={item.id}
                    className="rounded-md border border-emerald-200 bg-emerald-50/60 px-2 py-1 text-[11px] text-emerald-800"
                    title={item.needsProbe ? '登录态待实测，发布时会开页确认' : '已登录'}
                  >
                    {item.name}
                    {item.needsProbe ? ' · 待实测' : ''}
                  </span>
                ))}
              </div>
            )}
          </section>

          <p className="rounded-lg bg-muted/50 p-3 text-[11px] leading-relaxed text-muted-foreground">
            「只存草稿」不调用 AI、不需要 Key，直接把内容写进各平台草稿箱；
            「AI 一键发布」会为每个平台生成标题 / 摘要 / 标签并尝试自动点发布，点不到就退回草稿并说明停在哪一步。
          </p>
        </div>

        <footer className="flex items-center gap-2 border-t px-5 py-3">
          <button
            className="uga-btn-secondary flex-1 px-3 py-2 text-xs"
            disabled={busy || readyIds.length === 0}
            onClick={() => onPublish('draft', readyIds)}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            只存草稿（{readyIds.length}）
          </button>
          <button
            className="uga-btn-primary flex-1 px-3 py-2 text-xs"
            disabled={busy || readyIds.length === 0}
            onClick={() => onPublish('publish', readyIds)}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            AI 一键发布（{preflight.summary.auto}）
          </button>
        </footer>
      </aside>
    </div>
  )
}
