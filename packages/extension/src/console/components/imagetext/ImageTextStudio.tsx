/**
 * 爆款图文工作台（v5.3）
 *
 * 单页分区（生成 / 内容 / 风格 / 成品），不设阶段关卡：
 * - 生成：主题 + 页数 + 风格 + 读者 → AI 一次出 3~9 页（含封面与总结），不调用生图模型
 * - 内容：3 个标题候选、副标题、正文文案、标签；逐页编辑页型 / 版式 / 标题 / 要点，支持排序、删除、设为封面
 * - 风格：6 套确定性 Canvas 风格，点一下立即重合成，不重新生成文字、不花算力
 * - 成品：3:4 预览网格、单页重合成 / 下载、导出 PNG 图片包、去发布
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  GalleryHorizontal,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react'
import {
  IMAGE_TEXT_LAYOUT_LABEL,
  IMAGE_TEXT_PAGE_TYPE_LABEL,
  IMAGE_TEXT_STYLE_PRESETS,
  buildImagePackZip,
  checkImageText,
  emptyImageTextDraft,
  getImageTextStylePreset,
  imageTextScore,
  normalizeImageTextDraft,
  topIssue,
  type ContentProject,
  type ImageTextDraft,
  type ImageTextLayout,
  type ImageTextPage,
  type ImageTextPageType,
  type ImageTextResult,
} from '@ugaeo/core'
import { useConsoleStore } from '../../lib/store'
import { getBrandProfile } from '../../../lib/db/knowledge'
import { downloadBytes } from '../../../lib/package/io'
import { collectCardImages, listStalePageIds, renderCardImage, renderImageTextCards } from '../../lib/card-render'
import { useDraftSnapshot } from '../../lib/drafts'
import { readOperationDraft, writeOperationDraft } from '../../../lib/operation-drafts'

/** 图文工作台表单草稿：切页 / 刷新后主题、页数、读者、视图都还在 */
interface ImageTextUiDraft {
  topic: string
  pageCount: number
  audience: string
  advancedOpen: boolean
  view: 'grid' | 'carousel'
  activeIndex: number
}

export interface ImageTextStudioProps {
  project: ContentProject
  aiReady: boolean
  onChange: (next: ContentProject) => void
  onPersist: (next: ContentProject) => Promise<ContentProject | null>
}

const PAGE_COUNTS = [3, 4, 5, 6, 7, 8, 9]
const PAGE_TYPE_ORDER: ImageTextPageType[] = ['cover', 'content', 'summary']
const CONTENT_LAYOUTS: ImageTextLayout[] = ['points', 'list']

const PAGE_TYPE_STYLE: Record<ImageTextPageType, string> = {
  cover: 'bg-gradient-to-br from-[hsl(204_92%_44%)] to-[hsl(211_82%_32%)] text-white',
  content: 'uga-badge-ocean',
  summary: 'bg-emerald-50 text-emerald-700',
}

function presetStyle(presetId: string): { background: string } {
  const preset = getImageTextStylePreset(presetId)
  const bg =
    preset.background.type === 'gradient'
      ? `linear-gradient(135deg, ${preset.background.from}, ${preset.background.to})`
      : `linear-gradient(135deg, ${preset.background.from}, ${preset.background.to})`
  return { background: bg }
}

function dataUrlToDownload(dataUrl: string, filename: string): void {
  if (!dataUrl) return
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
}

function renormalizePages(pages: ImageTextPage[]): ImageTextPage[] {
  return pages.map((page, index) => ({
    ...page,
    id: page.id || `p${index + 1}`,
  }))
}

export function ImageTextStudio({ project, aiReady, onChange, onPersist }: ImageTextStudioProps) {
  const setNotice = useConsoleStore(s => s.setNotice)
  const brandRef = useRef<string>('')

  const draft = useMemo(
    () => normalizeImageTextDraft(project.master.imageText || emptyImageTextDraft()),
    [project.master.imageText]
  )
  const preset = getImageTextStylePreset(draft.stylePresetId || draft.style)
  const checks = useMemo(() => checkImageText(draft), [draft])
  const score = useMemo(() => imageTextScore(checks), [checks])
  const issue = useMemo(() => topIssue(checks), [checks])
  const failing = checks.filter(check => !check.ok).slice(0, 4)

  const [topic, setTopic] = useState(() => project.title || '')
  const [pageCount, setPageCount] = useState(() => Math.min(9, Math.max(3, draft.pages.length || 5)))
  const [audience, setAudience] = useState(project.audience || '')
  const [busy, setBusy] = useState(false)
  const [rendering, setRendering] = useState(false)
  const [error, setError] = useState('')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [brand, setBrand] = useState('')
  const [view, setView] = useState<'grid' | 'carousel'>('grid')
  const [activeIndex, setActiveIndex] = useState(0)
  const [copied, setCopied] = useState(false)

  useDraftSnapshot<ImageTextUiDraft>(
    `imagetext:${project.id}:ui`,
    { topic, pageCount, audience, advancedOpen, view, activeIndex },
    {
      label: '图文工作台 · 表单与视图',
      onRestore: stored => {
        if (typeof stored.topic === 'string') setTopic(stored.topic)
        if (typeof stored.pageCount === 'number' && Number.isFinite(stored.pageCount)) {
          setPageCount(Math.min(9, Math.max(3, Math.round(stored.pageCount))))
        }
        if (typeof stored.audience === 'string') setAudience(stored.audience)
        if (typeof stored.advancedOpen === 'boolean') setAdvancedOpen(stored.advancedOpen)
        if (stored.view === 'grid' || stored.view === 'carousel') setView(stored.view)
        if (typeof stored.activeIndex === 'number' && Number.isFinite(stored.activeIndex)) {
          setActiveIndex(Math.max(0, Math.round(stored.activeIndex)))
        }
      },
    }
  )

  useEffect(() => {
    getBrandProfile()
      .then(profile => {
        const name = profile?.brandName || ''
        brandRef.current = name
        setBrand(name)
      })
      .catch(() => undefined)
  }, [])

  // v5.3B：待重绘页面（没有卡片图或 hash 与当前内容 / 版式 / 风格 / 品牌不一致）
  const staleIds = useMemo(() => listStalePageIds(draft, brand), [draft, brand])
  const staleSet = useMemo(() => new Set(staleIds), [staleIds])
  const renderedSource = draft.pages.length

  useEffect(() => {
    setActiveIndex(index => Math.max(0, Math.min(index, renderedSource - 1)))
  }, [renderedSource])

  // 轮播视图键盘左右翻页
  useEffect(() => {
    if (view !== 'carousel') return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (event.key === 'ArrowLeft') setActiveIndex(index => Math.max(0, index - 1))
      if (event.key === 'ArrowRight') setActiveIndex(index => Math.min(renderedSource - 1, index + 1))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [view, renderedSource])

  const applyDraft = (nextDraft: ImageTextDraft, extra?: Partial<ContentProject>): ContentProject => {
    const updated: ContentProject = {
      ...project,
      ...(extra || {}),
      master: { ...project.master, imageText: { ...nextDraft, updatedAt: Date.now() } },
    }
    onChange(updated)
    return updated
  }

  const persistDraft = async (nextDraft: ImageTextDraft, base: ContentProject = project): Promise<ContentProject | null> => {
    const updated: ContentProject = {
      ...base,
      master: { ...base.master, imageText: { ...nextDraft, updatedAt: Date.now() } },
    }
    onChange(updated)
    return onPersist(updated)
  }

  const brandName = async (): Promise<string> => {
    if (brandRef.current) return brandRef.current
    const brand = await getBrandProfile().catch(() => null)
    brandRef.current = brand?.brandName || ''
    return brandRef.current
  }

  const renderAll = async (source: ImageTextDraft = draft, base: ContentProject = project) => {
    setRendering(true)
    try {
      const name = await brandName()
      const { draft: rendered, rendered: count, failed } = await renderImageTextCards(source, name)
      await persistDraft(rendered, base)
      if (count === 0 && failed === 0) setNotice({ kind: 'info', text: '卡片图已是最新' })
      else setNotice({ kind: failed ? 'error' : 'ok', text: `已合成 ${count} 张卡片图${failed ? `，${failed} 张失败` : ''}` })
    } catch (err) {
      setNotice({ kind: 'error', text: `卡片合成失败：${(err as Error).message}` })
    } finally {
      setRendering(false)
    }
  }

  const renderPage = async (pageId: string) => {
    const index = draft.pages.findIndex(page => page.id === pageId)
    if (index < 0) return
    setRendering(true)
    try {
      const name = await brandName()
      const page = draft.pages[index]
      const cardImage = await renderCardImage(page, {
        style: preset.name,
        presetId: preset.id,
        brandName: name,
        index,
        total: draft.pages.length,
      })
      if (!cardImage) throw new Error('浏览器未允许 Canvas 合成')
      const pages = draft.pages.map((item, i) => (i === index ? { ...item, cardImage } : item))
      const updated = normalizeImageTextDraft({ ...draft, pages, updatedAt: Date.now() })
      await persistDraft(updated)
    } catch (err) {
      setNotice({ kind: 'error', text: `重绘失败：${(err as Error).message}` })
    } finally {
      setRendering(false)
    }
  }

  const generate = async () => {
    const text = topic.trim()
    if (!text || busy) return
    if (!aiReady) {
      setError('还没有配置好 AI：到「设置 → AI 设置」补全官方鱼骨API Key 与模型后再生成')
      return
    }
    // 相同设置重复点生成：直接复用现有页面，不重复消耗算力；不同设置才提示会覆盖
    const generationSignature = JSON.stringify({ text, pageCount, style: preset.id, audience: audience.trim() })
    const lastKey = `imagetext:${project.id}:lastGenerated`
    try {
      const last = await readOperationDraft<{ signature: string; at: number }>(lastKey)
      if (last && last.signature === generationSignature && draft.pages.length > 0) {
        setNotice({
          kind: 'info',
          text: '当前草稿就是这组设置（主题 / 页数 / 风格 / 读者）的生成结果，没有重复消耗算力；改一下设置再点生成即可',
        })
        return
      }
    } catch {
      // 读取上次记录失败不影响生成
    }
    if (draft.pages.length > 0) {
      const ok = window.confirm('当前图文已有内容，重新生成会覆盖现有页面（含已编辑的文字与已合成的卡片）。继续吗？')
      if (!ok) return
    }
    setBusy(true)
    setError('')
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: {
          type: 'imagetext',
          topic: text,
          pages: pageCount,
          style: preset.name,
          audience: audience.trim() || undefined,
        },
      })
      if (!response?.ok) throw new Error(response?.error || '生成失败')
      const result = response.data as ImageTextResult
      const next = normalizeImageTextDraft({
        title: result.title || text,
        ...(result.titles?.length ? { titles: result.titles } : {}),
        ...(result.subtitle ? { subtitle: result.subtitle } : {}),
        caption: result.caption,
        tags: result.tags,
        pages: result.pages,
        style: preset.name,
        stylePresetId: preset.id,
        coverPrompt: result.coverPrompt,
        updatedAt: Date.now(),
      })
      const updated: ContentProject = {
        ...project,
        title: next.title,
        tags: next.tags.length ? next.tags : project.tags,
        master: { ...project.master, imageText: next },
      }
      onChange(updated)
      await onPersist(updated)
      void writeOperationDraft(lastKey, { signature: generationSignature, at: Date.now() }, '图文工作台 · 最近生成记录')
      setNotice({ kind: 'ok', text: `已生成 ${next.pages.length} 页，可继续改字、换风格或重绘` })
      void renderAll(next, updated)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const updateDraft = (patch: Partial<ImageTextDraft>) => {
    applyDraft(normalizeImageTextDraft({ ...draft, ...patch, updatedAt: Date.now() }))
  }

  const updatePage = (pageId: string, patch: Partial<ImageTextPage>) => {
    const pages = draft.pages.map(page => (page.id === pageId ? { ...page, ...patch } : page))
    updateDraft({ pages })
  }

  const movePage = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= draft.pages.length) return
    const pages = [...draft.pages]
    ;[pages[index], pages[target]] = [pages[target], pages[index]]
    updateDraft({ pages: renormalizePages(pages) })
  }

  const removePage = (pageId: string) => {
    if (draft.pages.length <= 1) {
      setNotice({ kind: 'error', text: '至少保留 1 页' })
      return
    }
    updateDraft({ pages: draft.pages.filter(page => page.id !== pageId) })
  }

  const setCover = (pageId: string) => {
    const target = draft.pages.find(page => page.id === pageId)
    if (!target) return
    const rest = draft.pages.filter(page => page.id !== pageId).map(page =>
      page.type === 'cover' ? { ...page, type: 'content' as const, layout: page.bullets?.length ? ('list' as const) : ('points' as const) } : page
    )
    updateDraft({ pages: [{ ...target, type: 'cover', layout: 'cover-hero' }, ...rest] })
  }

  const addPage = () => {
    const nextId = `p${Date.now().toString(36)}`
    const insertAt = Math.max(1, draft.pages.length - (draft.pages.length >= 3 ? 1 : 0))
    const page: ImageTextPage = {
      id: nextId,
      type: 'content',
      layout: 'points',
      heading: '新的一页结论',
      body: '一句话解释为什么',
    }
    const pages = [...draft.pages]
    pages.splice(insertAt, 0, page)
    updateDraft({ pages: renormalizePages(pages) })
  }

  const changeStyle = (presetId: string) => {
    if (presetId === (draft.stylePresetId || preset.id)) return
    const nextPreset = getImageTextStylePreset(presetId)
    const next = normalizeImageTextDraft({ ...draft, stylePresetId: nextPreset.id, style: nextPreset.name })
    applyDraft(next)
    void renderAll(next)
  }

  /** 复制标题 + 正文文案 + 话题（手动上传兜底用） */
  const copyCaption = async () => {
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
      setNotice({ kind: 'error', text: '还没有文案可复制' })
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
      setNotice({ kind: 'ok', text: '已复制标题 + 文案 + 话题标签，可粘贴到平台正文区' })
    } catch {
      setNotice({ kind: 'error', text: '浏览器未允许写剪贴板，请手动选中正文文案复制' })
    }
  }

  const exportPack = async () => {
    if (rendering) return
    let current = draft
    let images = collectCardImages(current)
    if (!images.length) {
      const name = await brandName()
      const { draft: rendered, rendered: count } = await renderImageTextCards(current, name)
      current = rendered
      await persistDraft(rendered)
      images = collectCardImages(rendered)
      if (!count && !images.length) {
        setNotice({ kind: 'error', text: '还没有合成好的卡片图，请先点「全部重合成」' })
        return
      }
    }
    try {
      const bytes = await buildImagePackZip({
        title: current.title || project.title || '图文',
        caption: current.caption || '',
        tags: current.tags,
        images,
      })
      const safeName = (current.title || project.title || '图文').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)
      downloadBytes(bytes, `${safeName}-图文卡片.zip`)
      setNotice({ kind: 'ok', text: `已导出图片包（${images.length} 张卡片图 + caption.txt）` })
    } catch (err) {
      setNotice({ kind: 'error', text: `导出图片包失败：${(err as Error).message}` })
    }
  }

  const pages = draft.pages

  return (
    <div className="space-y-4">
      {/* ① 生成 */}
      <section className="rounded-2xl border bg-muted/20 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-skydeep text-[11px] font-semibold text-white">1</span>
            生成一组新图文
          </h3>
          <span className="text-[10.5px] text-muted-foreground">文字卡片不调用生图模型，不额外消耗算力</span>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_120px_150px]">
          <textarea
            className="uga-input min-h-[68px] resize-y text-xs"
            placeholder="这组图文讲什么？例如：3 个让封面点击率翻倍的小技巧"
            value={topic}
            onChange={e => setTopic(e.target.value)}
          />
          <label className="text-[11px] text-muted-foreground">
            总页数（含封面总结）
            <select
              className="uga-input mt-1 text-xs"
              value={pageCount}
              onChange={e => setPageCount(Number(e.target.value))}
            >
              {PAGE_COUNTS.map(count => (
                <option key={count} value={count}>{count} 页</option>
              ))}
            </select>
          </label>
          <label className="text-[11px] text-muted-foreground">
            视觉风格
            <select
              className="uga-input mt-1 text-xs"
              value={preset.id}
              onChange={e => changeStyle(e.target.value)}
            >
              {IMAGE_TEXT_STYLE_PRESETS.map(item => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <input
            className="uga-input w-44 text-xs"
            placeholder="目标读者（可选）"
            value={audience}
            onChange={e => setAudience(e.target.value)}
          />
          <button className="uga-btn-ghost ml-auto px-2 py-1 text-[11px]" onClick={() => setAdvancedOpen(v => !v)}>
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${advancedOpen ? 'rotate-180' : ''}`} />
            高级设置
          </button>
          <button className="uga-btn-primary px-4 py-2 text-xs" disabled={busy || !topic.trim()} onClick={() => void generate()}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {busy ? '生成中…' : '生成图文'}
          </button>
        </div>
        {advancedOpen && (
          <div className="mt-2.5 rounded-xl border bg-card px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
            生成会按「封面 + 内容 + 总结」的页型结构返回：观点页是一句结论 + 一句解释，清单页是 2~4 条要点；
            生成后可以逐页改字，也可以只换风格立即重合成卡片，不需要重新调 AI。
          </div>
        )}
        {error && <p className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">{error}</p>}
      </section>

      {/* 体检条 */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-[11px]">
        <span className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
          score >= 85
            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
            : score >= 65
              ? 'border-amber-200 bg-amber-50 text-amber-700'
              : 'border-rose-200 bg-rose-50 text-rose-700'
        }`}>
          图文体检 {score} 分
        </span>
        {issue ? (
          <span className="min-w-0 flex-1 text-muted-foreground">
            优先处理：{issue.label} · {issue.detail}
          </span>
        ) : (
          <span className="min-w-0 flex-1 text-emerald-700">各项检查通过，可以合成卡片并导出图片包</span>
        )}
        {failing.length > 1 && (
          <span className="text-[10.5px] text-muted-foreground">还有 {failing.length - 1} 项待检查</span>
        )}
      </div>

      {/* ② 内容 */}
      <section className="rounded-2xl border bg-muted/20 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-skydeep text-[11px] font-semibold text-white">2</span>
            内容与页面（{pages.length} 页）
          </h3>
          <button className="uga-btn-secondary px-2.5 py-1 text-[11px]" onClick={addPage}>
            <Plus className="h-3.5 w-3.5" /> 加一页
          </button>
        </div>

        {/* 标题候选 */}
        {draft.titles && draft.titles.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {draft.titles.map((title, index) => {
              const active = title === draft.title
              return (
                <button
                  key={`${index}-${title}`}
                  className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] transition-colors ${
                    active ? 'border-primary/50 bg-accent font-medium text-primary' : 'bg-card hover:border-primary/30'
                  }`}
                  onClick={() => {
                    updateDraft({ title })
                    onChange({ ...project, title, master: { ...project.master, imageText: { ...draft, title, updatedAt: Date.now() } } })
                  }}
                >
                  {active && <Check className="h-3 w-3" />}
                  <span className="max-w-[280px] truncate">{title}</span>
                </button>
              )
            })}
          </div>
        )}

        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className="text-[11px] text-muted-foreground">
            标题（≤ 20 字）
            <input
              className="uga-input mt-1 text-xs"
              value={draft.title}
              onChange={e => {
                updateDraft({ title: e.target.value })
                onChange({ ...project, title: e.target.value, master: { ...project.master, imageText: { ...draft, title: e.target.value, updatedAt: Date.now() } } })
              }}
            />
          </label>
          <label className="text-[11px] text-muted-foreground">
            副标题（≤ 18 字）
            <input
              className="uga-input mt-1 text-xs"
              value={draft.subtitle || ''}
              onChange={e => updateDraft({ subtitle: e.target.value })}
            />
          </label>
          <label className="text-[11px] text-muted-foreground sm:col-span-2">
            正文文案（发布时填在平台正文区）
            <textarea
              className="uga-input mt-1 min-h-20 text-xs"
              value={draft.caption}
              onChange={e => updateDraft({ caption: e.target.value })}
            />
          </label>
          <label className="text-[11px] text-muted-foreground sm:col-span-2">
            话题标签（空格分隔）
            <input
              className="uga-input mt-1 text-xs"
              value={draft.tags.join(' ')}
              onChange={e => updateDraft({ tags: e.target.value.split(/\s+/).filter(Boolean) })}
            />
          </label>
        </div>

        {/* 页面列表 */}
        <div className="mt-4 space-y-2.5">
          {pages.map((page, index) => {
            const type = page.type || (index === 0 ? 'cover' : 'content')
            return (
              <div key={page.id} className="rounded-xl border bg-card p-3">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${PAGE_TYPE_STYLE[type]}`}>
                    {index + 1} · {IMAGE_TEXT_PAGE_TYPE_LABEL[type]}
                  </span>
                  <select
                    className="uga-input h-7 w-20 px-2 py-0 text-[11px]"
                    value={type}
                    onChange={e => {
                      const nextType = e.target.value as ImageTextPageType
                      updatePage(page.id, {
                        type: nextType,
                        layout:
                          nextType === 'cover'
                            ? 'cover-hero'
                            : nextType === 'summary'
                              ? 'summary'
                              : page.layout === 'list'
                                ? 'list'
                                : 'points',
                      })
                    }}
                  >
                    {PAGE_TYPE_ORDER.map(item => (
                      <option key={item} value={item}>{IMAGE_TEXT_PAGE_TYPE_LABEL[item]}</option>
                    ))}
                  </select>
                  {type === 'content' && (
                    <select
                      className="uga-input h-7 w-24 px-2 py-0 text-[11px]"
                      value={page.layout === 'list' ? 'list' : 'points'}
                      onChange={e => updatePage(page.id, { layout: e.target.value as ImageTextLayout })}
                    >
                      {CONTENT_LAYOUTS.map(item => (
                        <option key={item} value={item}>{IMAGE_TEXT_LAYOUT_LABEL[item]}</option>
                      ))}
                    </select>
                  )}
                  <div className="ml-auto flex items-center gap-1">
                    {type !== 'cover' && (
                      <button className="rounded-lg px-2 py-1 text-[10.5px] text-primary transition-colors hover:bg-accent" onClick={() => setCover(page.id)}>
                        设为封面
                      </button>
                    )}
                    <button className="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40" disabled={index === 0} onClick={() => movePage(index, -1)} title="上移">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button className="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40" disabled={index === pages.length - 1} onClick={() => movePage(index, 1)} title="下移">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button className="rounded-lg p-1 text-muted-foreground hover:bg-rose-50 hover:text-rose-600" onClick={() => removePage(page.id)} title="删除这一页">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <input
                    className="uga-input text-xs"
                    placeholder="这一页的大标题（结论句）"
                    value={page.heading}
                    onChange={e => updatePage(page.id, { heading: e.target.value })}
                  />
                  <input
                    className="uga-input text-xs"
                    placeholder="副标题（可选）"
                    value={page.subtitle || ''}
                    onChange={e => updatePage(page.id, { subtitle: e.target.value })}
                  />
                  <input
                    className="uga-input text-xs sm:col-span-2"
                    placeholder="一句解释（为什么 / 怎么做）"
                    value={page.body}
                    onChange={e => updatePage(page.id, { body: e.target.value })}
                  />
                  {(page.layout === 'list' || (page.bullets && page.bullets.length > 0) || type !== 'cover') && (
                    <textarea
                      className="uga-input min-h-[56px] text-xs sm:col-span-2"
                      placeholder="清单要点（每行一条，2~4 条，每条 ≤ 18 字）"
                      value={(page.bullets || []).join('\n')}
                      onChange={e =>
                        updatePage(page.id, {
                          bullets: e.target.value
                            .split('\n')
                            .map(line => line.trim())
                            .filter(Boolean)
                            .slice(0, 4),
                        })
                      }
                    />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* ③ 风格 */}
      <section className="rounded-2xl border bg-muted/20 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-skydeep text-[11px] font-semibold text-white">3</span>
            风格（点一下立即重新合成，不消耗算力）
          </h3>
          <span className="text-[10.5px] text-muted-foreground">当前：{preset.name}</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {IMAGE_TEXT_STYLE_PRESETS.map(item => {
            const active = item.id === preset.id
            return (
              <button
                key={item.id}
                className={`group flex items-center gap-3 rounded-xl border bg-card p-2.5 text-left transition-all ${
                  active ? 'border-primary/60 shadow-[0_0_0_3px_hsl(var(--primary)/0.12)]' : 'hover:border-primary/35'
                }`}
                onClick={() => changeStyle(item.id)}
                disabled={rendering}
              >
                <span
                  className="flex h-14 w-11 flex-shrink-0 items-end justify-start rounded-lg p-1.5 shadow-inner"
                  style={presetStyle(item.id)}
                >
                  <span className="h-1.5 w-5 rounded-full" style={{ background: item.accent }} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-xs font-medium">
                    {item.name}
                    {active && <Check className="h-3 w-3 text-primary" />}
                  </span>
                  <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">{item.description}</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* ④ 成品 */}
      <section className="rounded-2xl border bg-muted/20 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-skydeep text-[11px] font-semibold text-white">4</span>
            成品预览（3:4 · {pages.length} 页）
            {staleIds.length > 0 && (
              <span className="uga-chip-amber px-1.5 py-0 text-[10px]">待重绘 {staleIds.length} 页</span>
            )}
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="uga-seg p-0.5">
              <button
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] transition-colors ${
                  view === 'grid' ? 'bg-card font-medium text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
                onClick={() => setView('grid')}
              >
                <LayoutGrid className="h-3 w-3" /> 网格
              </button>
              <button
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] transition-colors ${
                  view === 'carousel' ? 'bg-card font-medium text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
                onClick={() => setView('carousel')}
              >
                <GalleryHorizontal className="h-3 w-3" /> 轮播
              </button>
            </div>
            <button className="uga-btn-secondary px-2.5 py-1 text-[11px]" onClick={() => void copyCaption()}>
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? '已复制' : '复制文案'}
            </button>
            <button
              className="uga-btn-secondary px-2.5 py-1 text-[11px]"
              onClick={() => void renderAll()}
              disabled={rendering}
              title={staleIds.length > 0 ? `只重合成有改动的 ${staleIds.length} 页` : '内容没变，点击不会重复合成'}
            >
              {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {staleIds.length > 0 ? `重绘待更新（${staleIds.length}）` : '全部重合成'}
            </button>
            <button className="uga-btn-secondary px-2.5 py-1 text-[11px]" onClick={() => void exportPack()} disabled={rendering}>
              <FileArchive className="h-3.5 w-3.5" />
              导出图片包
            </button>
          </div>
        </div>

        {pages.length === 0 ? (
          <div className="uga-empty py-10">
            <ImageIcon className="h-5 w-5 text-muted-foreground/70" />
            <p>还没有页面。在上面「生成」里输入主题，或手动加一页开始。</p>
          </div>
        ) : view === 'carousel' ? (
          (() => {
            const index = Math.max(0, Math.min(activeIndex, pages.length - 1))
            const page = pages[index]
            const src = page.cardImage || ''
            const stale = staleSet.has(page.id)
            return (
              <div className="grid gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
                <div className="mx-auto w-full max-w-[420px]">
                  <div className="relative aspect-[3/4] overflow-hidden rounded-2xl border bg-muted/40 shadow-[0_18px_40px_-26px_hsl(211_80%_30%_/_0.6)]">
                    {src ? (
                      <img src={src} alt={page.heading} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-1.5 p-4 text-center text-[11px] text-muted-foreground">
                        <ImageIcon className="h-5 w-5" />
                        <span>这一页还没合成，点「重绘」生成</span>
                      </div>
                    )}
                    <span className="absolute left-3 top-3 rounded-md bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white">
                      {IMAGE_TEXT_PAGE_TYPE_LABEL[page.type || 'content']} · {index + 1}/{pages.length}
                    </span>
                    {stale && (
                      <span className="absolute right-3 top-3 rounded-md bg-amber-500/90 px-2 py-0.5 text-[10px] font-medium text-white">
                        待重绘
                      </span>
                    )}
                    <button
                      className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-foreground shadow-md transition hover:bg-white disabled:opacity-30"
                      disabled={index === 0}
                      onClick={() => setActiveIndex(index - 1)}
                      aria-label="上一页"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-foreground shadow-md transition hover:bg-white disabled:opacity-30"
                      disabled={index === pages.length - 1}
                      onClick={() => setActiveIndex(index + 1)}
                      aria-label="下一页"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-center gap-1.5">
                    {pages.map((item, dotIndex) => (
                      <button
                        key={item.id}
                        className={`h-1.5 rounded-full transition-all ${
                          dotIndex === index ? 'w-5 bg-primary' : 'w-1.5 bg-muted-foreground/30 hover:bg-muted-foreground/50'
                        }`}
                        onClick={() => setActiveIndex(dotIndex)}
                        aria-label={`第 ${dotIndex + 1} 页`}
                      />
                    ))}
                  </div>
                  <p className="mt-2 text-center text-[10.5px] text-muted-foreground">
                    左右方向键翻页 · 第 {index + 1} / {pages.length} 页
                  </p>
                </div>

                <div className="min-w-0 space-y-2.5">
                  <div className="rounded-xl border bg-card p-3">
                    <p className="text-[10.5px] text-muted-foreground">这一页</p>
                    <p className="mt-1 text-sm font-semibold">{page.heading || '未命名页面'}</p>
                    {page.subtitle && <p className="mt-0.5 text-[11px] text-muted-foreground">{page.subtitle}</p>}
                    {page.body && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{page.body}</p>}
                    {page.bullets && page.bullets.length > 0 && (
                      <ul className="mt-2 space-y-1 text-[11px] text-muted-foreground">
                        {page.bullets.map(item => (
                          <li key={item}>· {item}</li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <button
                        className="uga-btn-primary px-3 py-1.5 text-[11px]"
                        onClick={() => void renderPage(page.id)}
                        disabled={rendering}
                      >
                        {rendering ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                        重绘这一页
                      </button>
                      <button
                        className="uga-btn-secondary px-3 py-1.5 text-[11px] disabled:opacity-40"
                        disabled={!src}
                        onClick={() => dataUrlToDownload(src, `${(draft.title || '图文').slice(0, 20)}-${index + 1}.png`)}
                      >
                        <Download className="h-3 w-3" /> 下载 PNG
                      </button>
                    </div>
                  </div>
                  <div className="rounded-xl border bg-card p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-[10.5px] text-muted-foreground">配文预览（与 caption.txt 一致）</p>
                      <button className="uga-link" onClick={() => void copyCaption()}>
                        复制
                      </button>
                    </div>
                    <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed">{draft.caption || '（还没有正文文案）'}</p>
                    {draft.tags.length > 0 && (
                      <p className="mt-1.5 text-[10.5px] text-primary">{draft.tags.map(tag => `#${tag}`).join(' ')}</p>
                    )}
                  </div>
                </div>
              </div>
            )
          })()
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {pages.map((page, index) => {
              const src = page.cardImage || ''
              const stale = staleSet.has(page.id)
              return (
                <div key={page.id} className="overflow-hidden rounded-xl border bg-card">
                  <button
                    className="relative block aspect-[3/4] w-full bg-muted/40"
                    title="点击打开轮播预览"
                    onClick={() => {
                      setActiveIndex(index)
                      setView('carousel')
                    }}
                  >
                    {src ? (
                      <img src={src} alt={page.heading} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-1.5 p-4 text-center text-[11px] text-muted-foreground">
                        <ImageIcon className="h-4 w-4" />
                        <span>待合成</span>
                      </div>
                    )}
                    <span className="absolute left-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white">
                      {IMAGE_TEXT_PAGE_TYPE_LABEL[page.type || 'content']} · {index + 1}
                    </span>
                    {stale && (
                      <span className="absolute right-2 top-2 rounded-md bg-amber-500/90 px-1.5 py-0.5 text-[10px] font-medium text-white">
                        待重绘
                      </span>
                    )}
                  </button>
                  <div className="space-y-1.5 p-2">
                    <p className="line-clamp-1 text-[11px] font-medium" title={page.heading}>{page.heading || '未命名页面'}</p>
                    <div className="flex items-center gap-1.5">
                      <button
                        className="uga-btn-secondary flex-1 justify-center px-2 py-1 text-[10.5px]"
                        onClick={() => void renderPage(page.id)}
                        disabled={rendering}
                      >
                        <RefreshCw className="h-3 w-3" /> {stale ? '重绘' : '再合成'}
                      </button>
                      <button
                        className="uga-btn-ghost px-2 py-1 text-[10.5px] disabled:opacity-40"
                        disabled={!src}
                        onClick={() => dataUrlToDownload(src, `${(draft.title || '图文').slice(0, 20)}-${index + 1}.png`)}
                        title="下载这一页 PNG"
                      >
                        <Download className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2.5 text-[11px]">
          <span className="text-muted-foreground">
            {staleIds.length === 0
              ? '全部页面已是最新，可导出 PNG 图片包或直接去发布'
              : `有 ${staleIds.length} 页改过文字 / 版式 / 风格，点「重绘待更新」只重合成这几页`}
          </span>
          <a className="uga-btn-primary px-3 py-1.5 text-[11px]" href="#publish" onClick={e => {
            e.preventDefault()
            document.getElementById('workbench-publish-btn')?.click()
          }}>
            <Send className="h-3 w-3" /> 去发布
          </a>
        </div>
      </section>
    </div>
  )
}
