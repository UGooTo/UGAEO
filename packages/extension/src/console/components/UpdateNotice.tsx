import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react'
import type { UpdateInfo } from '../../background/update-service'

/**
 * 更新提示
 *
 * 只在「GitHub 上有更新」时出现一枚小按钮，点开才展开说明。
 * 不做强制弹窗：用户正在发文时被打断会很不爽，更新是"知道了就行"的事。
 */
/**
 * 更新说明的轻量渲染
 *
 * GitHub Release 的正文是 Markdown，直接 <pre> 出来会带一堆 `##` 与 `-`。
 * 这里只做最小的两种处理（小标题 / 列表项），不引 Markdown 库 —— 为了一段说明
 * 让整包多几十 KB 不值得。
 */
function ReleaseNotes({ notes }: { notes: string }) {
  const lines = notes.replace(/\r\n/g, '\n').split('\n')
  return (
    <div className="space-y-1 text-[11.5px] leading-relaxed text-muted-foreground">
      {lines.map((line, index) => {
        const text = line.trim()
        if (!text) return <div key={index} className="h-1" />
        if (/^#{1,4}\s/.test(text)) {
          return (
            <p key={index} className="font-medium text-foreground">
              {text.replace(/^#{1,4}\s+/, '')}
            </p>
          )
        }
        if (/^[-*]\s+/.test(text)) {
          return (
            <p key={index} className="flex gap-1.5 pl-1">
              <span className="mt-[0.35em] h-1 w-1 flex-shrink-0 rounded-full bg-muted-foreground/60" />
              <span>{text.replace(/^[-*]\s+/, '')}</span>
            </p>
          )
        }
        return <p key={index}>{text}</p>
      })}
    </div>
  )
}

export function UpdateNotice() {
  const navigate = useNavigate()
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [open, setOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const [autoCheck, setAutoCheck] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (force = false) => {
    setChecking(true)
    setError('')
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'UPDATE_CHECK',
        payload: { force },
      })
      if (response?.ok) {
        setInfo(response.data as UpdateInfo | null)
        if (response.data?.error) setError(response.data.error as string)
      }
    } catch {
      setError('检查失败，请稍后再试')
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    chrome.runtime
      .sendMessage({ type: 'UPDATE_SETTINGS_GET' })
      .then(res => {
        if (!alive) return
        const enabled = res?.data?.autoCheck !== false
        setAutoCheck(enabled)
        if (enabled) void load(false)
      })
      .catch(() => {
        if (alive) void load(false)
      })
    return () => {
      alive = false
    }
  }, [load])

  const toggleAuto = async () => {
    const next = !autoCheck
    setAutoCheck(next)
    await chrome.runtime.sendMessage({ type: 'UPDATE_SETTINGS_SET', payload: { autoCheck: next } })
    if (next) void load(true)
  }

  const hasUpdate = info?.hasUpdate === true
  const zip = info?.assets.find(asset => asset.name.endsWith('.zip'))
  const crx = info?.assets.find(asset => asset.name.endsWith('.crx'))

  return (
    <>
      {hasUpdate && (
        <button
          className="flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
          onClick={() => setOpen(true)}
          title={`发现新版本 v${info?.latest}`}
        >
          <ArrowUpCircle className="h-3.5 w-3.5" />v{info?.latest} 可用
        </button>
      )}

      {open && info && (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-black/40 p-6 backdrop-blur-sm"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setOpen(false)
          }}
        >
          <div className="mt-10 w-full max-w-[560px] rounded-xl border bg-card shadow-2xl">
            <div className="flex items-start justify-between gap-2 border-b px-5 py-3">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                  <ArrowUpCircle className="h-4 w-4 text-emerald-600" />
                  发现新版本 v{info.latest}
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  当前 v{info.current}
                  {info.publishedAt && ` · 发布于 ${new Date(info.publishedAt).toLocaleDateString('zh-CN')}`}
                </p>
              </div>
              <button className="rounded p-1 text-muted-foreground hover:bg-muted" onClick={() => setOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[320px] overflow-y-auto px-5 py-3">
              {info.notes ? (
                <ReleaseNotes notes={info.notes} />
              ) : (
                <p className="text-[11.5px] text-muted-foreground">这一版没有写更新说明。</p>
              )}

              {error && (
                <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                  {error}
                </p>
              )}
            </div>

            <div className="space-y-2 border-t px-5 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  className="uga-btn-primary px-2.5 py-1.5 text-xs"
                  onClick={() => {
                    setOpen(false)
                    navigate('/settings?tab=update')
                  }}
                >
                  <ArrowUpCircle className="h-3.5 w-3.5" />
                  一键更新（前往版本更新）
                </button>
                {zip && (
                  <a
                    className="uga-btn-primary px-2.5 py-1.5 text-xs"
                    href={zip.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    下载 zip（推荐）
                  </a>
                )}
                {crx && (
                  <a className="uga-btn-secondary px-2.5 py-1.5 text-xs" href={crx.url} target="_blank" rel="noreferrer">
                    <Download className="h-3.5 w-3.5" />
                    下载 crx
                  </a>
                )}
                <a
                  className="uga-btn-secondary px-2.5 py-1.5 text-xs"
                  href={info.pageUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Release 页面
                </a>
                <button
                  className="uga-btn-ghost px-2 py-1.5 text-xs"
                  onClick={() => void load(true)}
                  disabled={checking}
                >
                  {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  重新检查
                </button>
              </div>

              <div className="rounded-lg bg-muted/50 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                <p className="mb-1 font-medium text-foreground">怎么升级（数据全部保留）</p>
                <p>
                  1. 推荐：点上面「一键更新」，在「设置 → 版本更新」授权一次扩展目录，之后点一下自动下载覆盖并重载；
                  <br />
                  2. 手动：下载 zip → 解压覆盖到原扩展目录 → <span className="font-mono">chrome://extensions</span> 点「重新加载」；
                  <br />
                  3. crx：把文件拖进扩展管理页即可（同一扩展 ID 会被替换）。
                </p>
                <p className="mt-1.5">
                  ⚠️ 全程<span className="font-medium text-foreground">不要点「移除」</span>：移除会清空本机数据与 API Key；
                  覆盖 + 重新加载不会丢。若已经移除过，装回后到「设置 → AI 设置 → 密钥保险箱」输入口令即可恢复 Key。
                </p>
                <p className="mt-1.5">
                  扩展加载自哪个目录、扩展 ID（由 manifest.key 固定）都不变，所以内容、知识库、草稿与 Key 都不会丢。
                </p>
              </div>

              <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <input type="checkbox" checked={autoCheck} onChange={() => void toggleAuto()} className="h-3.5 w-3.5" />
                自动检查更新（每 48 小时问一次 GitHub）
              </label>
            </div>
          </div>
        </div>
      )}

      {/* 没有更新时给一个「已是最新」的静默提示入口：放在设置里更合适，这里不做 */}
      {!hasUpdate && info && !info.error && (
        <span className="hidden">
          <CheckCircle2 className="h-3 w-3" />
        </span>
      )}
    </>
  )
}
