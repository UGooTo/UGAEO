import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ImageIcon,
  Loader2,
  RefreshCw,
  Sparkles,
  Wand2,
  XCircle,
} from 'lucide-react'
import {
  ARTICLE_TONE_LABEL,
  applyImages,
  checkArticle,
  checkScore,
  countChinese,
  type ArticleCheck,
  type ArticlePipelineResult,
  type ArticleTone,
} from '@ugaeo/core'
import { describeAIBlocker, getAISettings, isImageReady, type AISettings } from '../../lib/ai-settings'
import { AISettingsDialog } from './AISettingsDialog'

export interface IllustratedDraft {
  title: string
  summary: string
  tags: string[]
  markdown: string
}

/** 一次生成最多配几张图：多了会排队几分钟，用户等不起 */
const MAX_IMAGES = 5

type StageState = 'pending' | 'running' | 'done' | 'failed'

interface Stage {
  id: string
  label: string
  state: StageState
  detail?: string
}

/**
 * 带插图的文章生成（文章模式）
 *
 * 参考 gzh-article-pipeline 的成稿链路，但只留「文字 + 配图」这一段：
 *   写正文（一次请求）→ 逐张生图 → 插回正文 → 质检
 *
 * 之所以把生图和写文拆开：文本模型 10~30s，生图模型可能更慢。串成一次请求的话，
 * 一张图失败整篇就没了；拆开之后图挂了正文还在，用户可以只重试图。
 */
export function ArticlePipelinePanel({ onApply }: { onApply: (draft: IllustratedDraft) => void }) {
  const [topic, setTopic] = useState('')
  const [audience, setAudience] = useState('')
  const [tone, setTone] = useState<ArticleTone>('plain')
  const [sections, setSections] = useState(4)
  const [withImages, setWithImages] = useState(true)

  const [busy, setBusy] = useState(false)
  const [stages, setStages] = useState<Stage[]>([])
  const [error, setError] = useState('')
  const [result, setResult] = useState<ArticlePipelineResult | null>(null)
  const [markdown, setMarkdown] = useState('')
  const [imageCount, setImageCount] = useState(0)
  const [checks, setChecks] = useState<ArticleCheck[]>([])
  const [settings, setSettings] = useState<AISettings | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const timerRef = useRef<number | null>(null)

  const loadSettings = useCallback(() => {
    getAISettings().then(setSettings).catch(() => setSettings(null))
  }, [])

  useEffect(() => {
    loadSettings()
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes.aiSettings) loadSettings()
    }
    chrome.storage.onChanged.addListener(onChanged)
    return () => chrome.storage.onChanged.removeListener(onChanged)
  }, [loadSettings])

  useEffect(() => {
    if (!busy) {
      if (timerRef.current) window.clearInterval(timerRef.current)
      timerRef.current = null
      setElapsed(0)
      return
    }
    const started = Date.now()
    timerRef.current = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 500)
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [busy])

  const blocker = settings ? describeAIBlocker(settings, 'text') : null
  const imageReady = settings ? isImageReady(settings) : false

  const setStage = (id: string, patch: Partial<Stage>) => {
    setStages(prev => prev.map(stage => (stage.id === id ? { ...stage, ...patch } : stage)))
  }

  const runImage = async (prompt: string): Promise<string | null> => {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: { type: 'image', prompt, size: '1024x1024' },
      })
      if (!response?.ok) return null
      const data = response.data as { dataUrl?: string } | undefined
      return data?.dataUrl || null
    } catch {
      return null
    }
  }

  const generate = async () => {
    if (!topic.trim() || busy || blocker) return
    setBusy(true)
    setError('')
    setResult(null)
    setMarkdown('')
    setChecks([])
    setImageCount(0)

    const wantImages = withImages && imageReady
    setStages([
      { id: 'text', label: '写正文', state: 'running' },
      ...(wantImages ? [{ id: 'image', label: '生成配图', state: 'pending' as StageState }] : []),
      { id: 'qa', label: '质检', state: 'pending' },
    ])

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: {
          type: 'illustrated',
          topic: topic.trim(),
          audience: audience.trim() || undefined,
          tone,
          sections,
        },
      })
      if (!response?.ok) throw new Error(response?.error || '生成失败')
      const data = response.data as ArticlePipelineResult
      if (!data?.markdown?.trim()) throw new Error('AI 没有返回正文，换个说法再试')

      setResult(data)
      setMarkdown(data.markdown)
      setStage('text', { state: 'done', detail: `${countChinese(data.markdown)} 字` })

      let nextMarkdown = data.markdown
      if (wantImages && data.images.length > 0) {
        const prompts = data.images.slice(0, MAX_IMAGES)
        setStage('image', { state: 'running', detail: `0 / ${prompts.length}` })
        const urls: Array<string | null> = []
        for (let i = 0; i < prompts.length; i += 1) {
          const url = await runImage(prompts[i].prompt)
          urls.push(url)
          setImageCount(urls.filter(Boolean).length)
          setStage('image', {
            state: i === prompts.length - 1 ? 'done' : 'running',
            detail: `${urls.filter(Boolean).length} / ${prompts.length} 张`,
          })
        }
        nextMarkdown = applyImages(data.markdown, prompts, urls)
        setMarkdown(nextMarkdown)
        if (urls.every(url => !url)) {
          setStage('image', { state: 'failed', detail: '全部失败，正文已保留' })
        }
      }

      setStage('qa', { state: 'running' })
      setChecks(checkArticle(nextMarkdown, data.title))
      setStage('qa', { state: 'done' })
    } catch (err) {
      setError((err as Error).message)
      setStages(prev => prev.map(s => (s.state === 'running' ? { ...s, state: 'failed' } : s)))
    } finally {
      setBusy(false)
    }
  }

  const score = checks.length ? checkScore(checks) : null
  const failedChecks = checks.filter(c => !c.ok)

  return (
    <section className="uga-card p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-medium">
            <Wand2 className="h-4 w-4 text-primary" />
            AI 生成带插图文章
          </h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            一次出标题、正文与配图，图会自动插到对应小节；不满意可以只重生成
          </p>
        </div>
        <span className="rounded-md border border-primary/25 bg-primary/5 px-2 py-0.5 text-[10.5px] text-primary">
          950~1300 字 · 短段落 · 首段不剧透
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

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <input
          className="uga-input"
          value={topic}
          onChange={e => setTopic(e.target.value)}
          placeholder="写什么？例如：为什么同样发 30 个平台，有人有效果有人没有"
          onKeyDown={e => {
            if (e.key === 'Enter' && !busy) void generate()
          }}
        />
        <input
          className="uga-input"
          value={audience}
          onChange={e => setAudience(e.target.value)}
          placeholder="写给谁（可不填）"
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
        <label className="flex items-center gap-1 text-muted-foreground">
          语气
          <select
            className="rounded-md border bg-background px-1.5 py-1 text-[11px]"
            value={tone}
            onChange={e => setTone(e.target.value as ArticleTone)}
          >
            {Object.entries(ARTICLE_TONE_LABEL).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1 text-muted-foreground">
          小节
          <select
            className="rounded-md border bg-background px-1.5 py-1 text-[11px]"
            value={sections}
            onChange={e => setSections(Number(e.target.value))}
          >
            {[3, 4, 5, 6].map(n => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-muted-foreground">
          <input
            type="checkbox"
            checked={withImages}
            onChange={e => setWithImages(e.target.checked)}
            className="h-3.5 w-3.5"
          />
          自动配图
          {withImages && !imageReady && (
            <span className="text-amber-600 dark:text-amber-400">（未配生图模型，只出文字）</span>
          )}
        </label>
        <button
          className="uga-btn-primary ml-auto px-3 py-1.5 text-xs disabled:opacity-60"
          onClick={() => void generate()}
          disabled={busy || !topic.trim() || !!blocker}
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {busy ? `生成中 ${elapsed}s` : '生成文章'}
        </button>
      </div>

      {stages.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-muted/40 px-3 py-2">
          {stages.map(stage => (
            <span key={stage.id} className="flex items-center gap-1.5 text-[11px]">
              {stage.state === 'running' ? (
                <Loader2 className="h-3 w-3 animate-spin text-primary" />
              ) : stage.state === 'done' ? (
                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
              ) : stage.state === 'failed' ? (
                <XCircle className="h-3 w-3 text-red-500" />
              ) : (
                <span className="h-3 w-3 rounded-full border border-border" />
              )}
              <span className={stage.state === 'pending' ? 'text-muted-foreground/60' : ''}>{stage.label}</span>
              {stage.detail && <span className="text-muted-foreground/70">· {stage.detail}</span>}
            </span>
          ))}
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-3 rounded-lg border bg-background p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" title={result.title}>
                {result.title}
              </p>
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                {result.summary || '（无摘要）'}
              </p>
              <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-muted-foreground">
                <span>{countChinese(markdown)} 字</span>
                <span>{imageCount} 张配图</span>
                {result.tags.length > 0 && <span>{result.tags.join(' / ')}</span>}
              </p>
            </div>
            {score !== null && (
              <div
                className={`flex-shrink-0 rounded-lg px-2.5 py-1.5 text-center ${
                  score >= 85
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : score >= 65
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300'
                      : 'bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-300'
                }`}
              >
                <div className="text-base font-semibold leading-none tabular-nums">{score}</div>
                <div className="mt-0.5 text-[9.5px]">质检分</div>
              </div>
            )}
          </div>

          {failedChecks.length > 0 && (
            <ul className="mt-2 space-y-0.5">
              {failedChecks.slice(0, 4).map(check => (
                <li key={check.id} className="flex items-start gap-1.5 text-[10.5px] text-muted-foreground">
                  <span
                    className={`mt-1 h-1.5 w-1.5 flex-shrink-0 rounded-full ${
                      check.level === 'error' ? 'bg-red-400' : 'bg-amber-400'
                    }`}
                  />
                  <span>
                    <span className="text-foreground">{check.label}</span>：{check.detail}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button
              className="uga-btn-primary px-2.5 py-1 text-xs"
              onClick={() =>
                onApply({
                  title: result.title,
                  summary: result.summary,
                  tags: result.tags,
                  markdown,
                })
              }
            >
              <Check className="h-3.5 w-3.5" />
              插入编辑器
            </button>
            <button
              className="uga-btn-secondary px-2.5 py-1 text-xs"
              onClick={() => void generate()}
              disabled={busy}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重新生成
            </button>
            {result.images.length > 0 && (
              <span className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                <ImageIcon className="h-3 w-3" />
                共 {result.images.length} 条配图建议，已用前 {Math.min(MAX_IMAGES, result.images.length)} 条
              </span>
            )}
          </div>
        </div>
      )}

      <AISettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </section>
  )
}
