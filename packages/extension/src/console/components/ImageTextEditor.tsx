import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  ImageOff,
  GalleryHorizontal,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react'
import {
  IMAGE_TEXT_STYLES,
  checkImageText,
  emptyImageTextDraft,
  fallbackImagePrompt,
  imageTextScore,
  topIssue,
  type ImageTextCheck,
  type ImageTextDraft,
  type ImageTextPage,
  type ImageTextResult,
} from '@ugaeo/core'
import { describeAIBlocker, getAISettings, isImageReady, type AISettings } from '../../lib/ai-settings'
import { loadImageText, saveImageText } from '../../lib/imagetext-store'
import { AISettingsDialog } from './AISettingsDialog'

/** 一次最多生成几页（生图是串行的，多了要等很久） */
const MAX_IMAGE_PAGES = 6

function newPage(index: number): ImageTextPage {
  return { id: `p${Date.now().toString(36)}${index}`, heading: '', body: '' }
}

/**
 * 图文编辑器（图片 + 文案）
 *
 * 与文章编辑器共用一套骨架：上面生成、中间编辑、底部只有一个「保存」。
 * 不做平台选择与发布方式 —— 图文目前是素材产出，发布仍走人工（平台的图文接口
 * 各家都不一样，硬做只会做出「看着能发、实际发不出去」的假按钮）。
 *
 * 右侧的体检栏是这一页的重点：图文的失败几乎都发生在「字太多」和「页与页重复」，
 * 这些肉眼看不出来，必须由规则实时算分并指出第几页。
 */
export function ImageTextEditor() {
  const navigate = useNavigate()
  const [draft, setDraft] = useState<ImageTextDraft>(emptyImageTextDraft())
  const [ready, setReady] = useState(false)
  const [topic, setTopic] = useState('')
  const [pages, setPages] = useState(5)
  const [style, setStyle] = useState<string>(IMAGE_TEXT_STYLES[0])
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [settings, setSettings] = useState<AISettings | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [savingPage, setSavingPage] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const timerRef = useRef<number | null>(null)

  const loadSettings = useCallback(() => {
    getAISettings().then(setSettings).catch(() => setSettings(null))
  }, [])

  useEffect(() => {
    loadImageText().then(next => {
      setDraft(next)
      setStyle(next.style || IMAGE_TEXT_STYLES[0])
      setReady(true)
    })
    loadSettings()
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes.aiSettings) loadSettings()
    }
    chrome.storage.onChanged.addListener(onChanged)
    return () => chrome.storage.onChanged.removeListener(onChanged)
  }, [loadSettings])

  useEffect(() => {
    if (!savedAt) return
    const timer = window.setTimeout(() => setSavedAt(null), 2500)
    return () => window.clearTimeout(timer)
  }, [savedAt])

  const blocker = settings ? describeAIBlocker(settings, 'text') : null
  const imageReady = settings ? isImageReady(settings) : false

  const patch = (updates: Partial<ImageTextDraft>) => setDraft(prev => ({ ...prev, ...updates }))

  const updatePage = (id: string, updates: Partial<ImageTextPage>) =>
    setDraft(prev => ({
      ...prev,
      pages: prev.pages.map(page => (page.id === id ? { ...page, ...updates } : page)),
    }))

  const movePage = (index: number, delta: number) => {
    setDraft(prev => {
      const next = [...prev.pages]
      const target = index + delta
      if (target < 0 || target >= next.length) return prev
      ;[next[index], next[target]] = [next[target], next[index]]
      return { ...prev, pages: next }
    })
  }

  const runImage = async (prompt: string): Promise<{ url?: string; error?: string }> => {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: { type: 'image', prompt, size: '768x1024' },
      })
      if (!response?.ok) return { error: response?.error || '生图失败' }
      const data = response.data as { dataUrl?: string } | undefined
      return data?.dataUrl ? { url: data.dataUrl } : { error: '生图接口没有返回图片' }
    } catch (err) {
      return { error: (err as Error).message }
    }
  }

  /** 逐页生图：串行是为了不让生图接口限流，进度直接写在页上 */
  const generateImages = async (nextDraft: ImageTextDraft) => {
    if (!imageReady) return
    const targets = nextDraft.pages.slice(0, MAX_IMAGE_PAGES)
    for (let i = 0; i < targets.length; i += 1) {
      const page = targets[i]
      setProgress(`生成图片 ${i + 1} / ${targets.length}`)
      const prompt =
        page.imagePrompt || fallbackImagePrompt(page.heading, page.body, nextDraft.style || style)
      const { url, error: imageError } = await runImage(prompt)
      updatePage(page.id, { image: url, imageError })
    }
    setProgress('')
  }

  const generate = async () => {
    if (!topic.trim() || busy || blocker) return
    setBusy(true)
    setError('')
    setProgress('规划要点…')
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: { type: 'imagetext', topic: topic.trim(), pages, style },
      })
      if (!response?.ok) throw new Error(response?.error || '生成失败')
      const data = response.data as ImageTextResult
      if (!data?.pages?.length) throw new Error('AI 没有返回要点页，换个主题再试')

      const next: ImageTextDraft = {
        title: data.title,
        coverPrompt: data.coverPrompt,
        caption: data.caption,
        tags: data.tags,
        style,
        pages: data.pages.map((page, index) => ({ ...page, id: `p${index + 1}` })),
        updatedAt: Date.now(),
      }
      setDraft(next)
      await saveImageText(next)

      if (imageReady) {
        await generateImages(next)
        await saveImageText(next)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setProgress('')
      setBusy(false)
    }
  }

  const regeneratePage = async (page: ImageTextPage) => {
    if (!imageReady) return
    setSavingPage(page.id)
    const prompt =
      page.imagePrompt ||
      fallbackImagePrompt(page.heading, page.body, draft.style || style)
    const { url, error: imageError } = await runImage(prompt)
    updatePage(page.id, { image: url, imageError })
    setSavingPage(null)
  }

  /** 保存后直接去发布页：图文在那边是「本次发布」的第三条来源 */
  const handleSave = async () => {
    await saveImageText(draft)
    setSavedAt(Date.now())
    navigate('/sync')
  }

  const checks = checkImageText(draft)
  const score = imageTextScore(checks)
  const issue = topIssue(checks)

  if (!ready) {
    return (
      <div className="uga-card flex items-center justify-center p-10 text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> 正在读取图文草稿…
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* 生成条 */}
      <section className="uga-card p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-medium">
              <Wand2 className="h-4 w-4 text-primary" />
              AI 生成图文
            </h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              一个主题出封面 + 要点页 + 文案，图片与文字都能逐页改
            </p>
          </div>
          <span className="rounded-md border border-primary/25 bg-primary/5 px-2 py-0.5 text-[10.5px] text-primary">
            每页一句结论 · 34 字以内
          </span>
        </div>

        {blocker && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
            <span className="flex-1">{blocker.message}</span>
            <button className="uga-btn-secondary px-2 py-1 text-[11px]" onClick={() => setSettingsOpen(true)}>
              去设置
            </button>
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
          <input
            className="uga-input"
            value={topic}
            onChange={e => setTopic(e.target.value)}
            placeholder="做什么主题的图文？例如：新手用 Excel 的三个救命快捷键"
            onKeyDown={e => {
              if (e.key === 'Enter' && !busy) void generate()
            }}
          />
          <div className="flex gap-2">
            <select
              className="uga-input"
              value={pages}
              onChange={e => setPages(Number(e.target.value))}
              title="要点页数量（不含封面）"
            >
              {[3, 4, 5, 6, 7].map(n => (
                <option key={n} value={n}>
                  {n} 页
                </option>
              ))}
            </select>
            <select className="uga-input" value={style} onChange={e => setStyle(e.target.value)}>
              {IMAGE_TEXT_STYLES.map(item => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            className="uga-btn-primary px-3 py-1.5 text-xs disabled:opacity-60"
            onClick={() => void generate()}
            disabled={busy || !topic.trim() || !!blocker}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {busy ? progress || '生成中…' : '生成图文'}
          </button>
          <button
            className="uga-btn-secondary px-2.5 py-1.5 text-xs"
            onClick={() =>
              patch({ pages: [...draft.pages, newPage(draft.pages.length + 1)] })
            }
          >
            <Plus className="h-3.5 w-3.5" /> 加一页
          </button>
          {!imageReady && (
            <span className="text-[10.5px] text-muted-foreground">
              没有配生图模型，只出文字与画面描述（每页可手动换图）
            </span>
          )}
        </div>

        {error && (
          <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            {error}
          </div>
        )}
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        {/* 编辑区 */}
        <div className="space-y-4">
          <section className="uga-card space-y-3 p-5">
            <label className="block">
              <span className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                标题
                <span className={draft.title.length > 20 ? 'text-red-500' : ''}>
                  {draft.title.length} / 20
                </span>
              </span>
              <input
                className="uga-input"
                value={draft.title}
                onChange={e => patch({ title: e.target.value })}
                placeholder="20 字以内，具体、有钩子"
              />
            </label>

            <label className="block">
              <span className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                正文文案
                <span>{draft.caption.length} 字</span>
              </span>
              <textarea
                className="uga-input min-h-[110px] resize-y leading-relaxed"
                value={draft.caption}
                onChange={e => patch({ caption: e.target.value })}
                placeholder="口语化，短句；结尾加一句「你会怎么选 / 收藏备用」"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[11px] text-muted-foreground">话题标签（逗号分隔）</span>
              <input
                className="uga-input"
                value={draft.tags.join('，')}
                onChange={e =>
                  patch({
                    tags: e.target.value
                      .split(/[,，\s]+/)
                      .map(t => t.replace(/^#+/, '').trim())
                      .filter(Boolean),
                  })
                }
                placeholder="封面，排版，效率工具"
              />
            </label>
          </section>

          {/* 图片页 */}
          <section className="uga-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-medium">
                <GalleryHorizontal className="h-4 w-4 text-muted-foreground" />
                图片页
                <span className="text-xs font-normal text-muted-foreground">{draft.pages.length} 页</span>
              </h3>
              <span className="text-[10.5px] text-muted-foreground">第 1 页是封面</span>
            </div>

            {draft.pages.length === 0 ? (
              <div className="rounded-lg border border-dashed px-4 py-10 text-center text-xs text-muted-foreground">
                还没有页面。上面填一个主题生成，或点「加一页」自己写。
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {draft.pages.map((page, index) => (
                  <div key={page.id} className="rounded-lg border bg-background p-2.5">
                    <div className="mb-2 flex items-center justify-between text-[10.5px] text-muted-foreground">
                      <span>{index === 0 ? '封面' : `第 ${index + 1} 页`}</span>
                      <span className="flex items-center gap-0.5">
                        <button
                          className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                          onClick={() => movePage(index, -1)}
                          disabled={index === 0}
                          title="前移"
                        >
                          <ArrowLeft className="h-3 w-3" />
                        </button>
                        <button
                          className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                          onClick={() => movePage(index, 1)}
                          disabled={index === draft.pages.length - 1}
                          title="后移"
                        >
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        <button
                          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-red-500"
                          onClick={() =>
                            patch({ pages: draft.pages.filter(item => item.id !== page.id) })
                          }
                          title="删除这一页"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    </div>

                    <button
                      className="group relative mb-2 block w-full overflow-hidden rounded-md border bg-muted/40"
                      style={{ aspectRatio: '3 / 4' }}
                      onClick={() => void regeneratePage(page)}
                      disabled={!imageReady || savingPage === page.id}
                      title={imageReady ? '点击重新生图' : '没有配生图模型'}
                    >
                      {page.image ? (
                        <img src={page.image} alt={page.heading} className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
                          {savingPage === page.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : page.imageError ? (
                            <ImageOff className="h-4 w-4" />
                          ) : (
                            <GalleryHorizontal className="h-4 w-4" />
                          )}
                          <span className="px-2 text-center text-[10px] leading-tight">
                            {savingPage === page.id
                              ? '生图中…'
                              : page.imageError
                                ? '生图失败，点此重试'
                                : '没有图，点此生成'}
                          </span>
                        </span>
                      )}
                      {imageReady && page.image && (
                        <span className="absolute right-1 top-1 rounded bg-black/50 px-1.5 py-0.5 text-[9.5px] text-white opacity-0 transition-opacity group-hover:opacity-100">
                          重生成
                        </span>
                      )}
                    </button>

                    <input
                      className="w-full rounded border bg-background px-2 py-1 text-xs font-medium"
                      value={page.heading}
                      onChange={e => updatePage(page.id, { heading: e.target.value })}
                      placeholder="一句结论（≤14 字）"
                    />
                    <textarea
                      className="mt-1 w-full resize-none rounded border bg-background px-2 py-1 text-[11px] leading-relaxed"
                      rows={2}
                      value={page.body}
                      onChange={e => updatePage(page.id, { body: e.target.value })}
                      placeholder="一句解释（≤34 字）"
                    />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* 体检栏 */}
        <aside className="space-y-3">
          <section className="uga-card p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium">发布前体检</h3>
              <span
                className={`rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums ${
                  score >= 85
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : score >= 65
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300'
                      : 'bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-300'
                }`}
              >
                {score}
              </span>
            </div>

            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full transition-all ${
                  score >= 85 ? 'bg-emerald-500' : score >= 65 ? 'bg-amber-500' : 'bg-red-500'
                }`}
                style={{ width: `${score}%` }}
              />
            </div>

            {issue ? (
              <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[10.5px] leading-relaxed text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                <AlertCircle className="mt-0.5 h-3 w-3 flex-shrink-0" />
                <span>
                  先处理「{issue.label}」：{issue.detail}
                </span>
              </p>
            ) : (
              <p className="mt-2 flex items-center gap-1.5 rounded-md bg-emerald-50 px-2 py-1.5 text-[10.5px] text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                各项都过了，可以直接用
              </p>
            )}

            <ul className="mt-2.5 space-y-1">
              {checks.map(check => (
                <CheckRow key={check.id} check={check} />
              ))}
            </ul>
          </section>

          <section className="uga-card p-4 text-[10.5px] leading-relaxed text-muted-foreground">
            <h3 className="mb-1.5 text-xs font-medium text-foreground">为什么卡这些</h3>
            <p>· 标题 20 字：小红书 / 小绿书标题超出会被折叠，点击率直接掉一半。</p>
            <p className="mt-1">· 每页 ≤ 34 字：图上的字要一眼看完，字多就变成「看字不看图」。</p>
            <p className="mt-1">· 页数 2~9：少于 2 页没有翻页感，多于 9 页完读率断崖。</p>
          </section>
        </aside>
      </div>

      {/* 底部：只有保存 */}
      <section className="uga-card flex flex-wrap items-center justify-between gap-2 px-5 py-3">
        <p className="text-[11px] text-muted-foreground">
          图文草稿只存在本机浏览器，随时可以回来接着改
          {draft.updatedAt ? ` · 上次保存 ${new Date(draft.updatedAt).toLocaleString('zh-CN')}` : ''}
        </p>
        <div className="flex items-center gap-2">
          {savedAt && (
            <span className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" /> 已保存
            </span>
          )}
          <button className="uga-btn-primary px-3 py-1.5 text-xs" onClick={() => void handleSave()}>
            <Save className="h-3.5 w-3.5" />
            保存
          </button>
        </div>
      </section>

      <AISettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  )
}

function CheckRow({ check }: { check: ImageTextCheck }) {
  return (
    <li className="flex items-start gap-1.5 text-[10.5px] leading-relaxed">
      {check.ok ? (
        <CheckCircle2 className="mt-0.5 h-3 w-3 flex-shrink-0 text-emerald-500" />
      ) : (
        <span
          className={`mt-1 h-1.5 w-1.5 flex-shrink-0 rounded-full ${
            check.level === 'error' ? 'bg-red-400' : 'bg-amber-400'
          }`}
        />
      )}
      <span className={check.ok ? 'text-muted-foreground' : ''}>
        <span className={check.ok ? '' : 'text-foreground'}>{check.label}</span>
        <span className="text-muted-foreground/80"> · {check.detail}</span>
      </span>
    </li>
  )
}
