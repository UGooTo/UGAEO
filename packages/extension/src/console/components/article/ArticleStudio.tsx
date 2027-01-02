/**
 * 文章工作台 · 编辑 v1（v5.2 §5.5）
 *
 * 工具栏（全文级 AI：改写 / AI 出稿 / 标题候选 / 摘要 / 标签 / 配图 / 大纲 / 撤销）
 * + ≥1280px 双栏（左编辑 58% + 右预览 42%，窄屏 Tab 切换）+ 配图资产区。
 * 每次 AI 操作前自动 push 一份文本快照（meta.revisions ≤10）；配图不随撤销回滚。
 * 明确不做（v6）：选区浮条、Markdown 格式化工具条、独立版本历史抽屉、滚动同步。
 */
import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Minus,
  Quote,
  Sparkles,
  Strikethrough,
  Table,
  Undo2,
} from 'lucide-react'
import {
  resolveAssets,
  type ArticleOutlineResult,
  type ArticlePipelineResult,
  type ContentAsset,
  type ContentProject,
  type DraftResult,
  type HotContext,
  type RewriteMode,
  type ViralTemplate,
} from '@ugaeo/core'
import { useConsoleStore } from '../../lib/store'
import { renderMarkdown } from '../../lib/markdown'
import { TitleCandidates } from './TitleCandidates'
import { pushRevision, readRevisions, undoLastRevision } from '../../../lib/article/revisions'
import {
  addAsset,
  appendAssetToMarkdown,
  fileToDataUrl,
  removeAsset,
  setCoverAsset,
} from '../../../lib/article/assets'
import { recordPreferenceSample } from '../../../lib/rsi/preferences'
import { persistDraftNow, useDraftSnapshot } from '../../lib/drafts'

export interface ArticleStudioProps {
  project: ContentProject
  aiReady: boolean
  onChange: (next: ContentProject) => void
  onPersist: (next: ContentProject) => Promise<ContentProject | null>
}

type Panel = 'rewrite' | 'draft' | 'image' | 'outline' | null
type DraftLength = 'short' | 'medium' | 'long'

interface ArticleUiDraft {
  panel: Panel
  rewriteMode: RewriteMode
  customInstruction: string
  draftLength: DraftLength
  draftPrompt: string
  imagePrompt: string
  candidates: string[]
  outline: ArticleOutlineResult | null
  mobileView: 'edit' | 'preview'
}

const REWRITE_LABELS: Record<RewriteMode, string> = {
  polish: '润色',
  expand: '扩写',
  condense: '精简',
}

const DRAFT_LENGTHS: Array<{ id: DraftLength; label: string }> = [
  { id: 'short', label: '短（约 600~900 字）' },
  { id: 'medium', label: '中（约 1200~1600 字）' },
  { id: 'long', label: '长（约 2000~2600 字）' },
]

function chineseCount(text: string): number {
  return (text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/[^\u4e00-\u9fa5]/g, '').length
}

export function ArticleStudio({ project, aiReady, onChange, onPersist }: ArticleStudioProps) {
  const setNotice = useConsoleStore(s => s.setNotice)
  const [panel, setPanel] = useState<Panel>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [rewriteMode, setRewriteMode] = useState<RewriteMode>('polish')
  const [customInstruction, setCustomInstruction] = useState('')
  const [draftLength, setDraftLength] = useState<DraftLength>('medium')
  const [draftPrompt, setDraftPrompt] = useState('')
  const [imagePrompt, setImagePrompt] = useState('')
  const [candidates, setCandidates] = useState<string[]>([])
  const [outline, setOutline] = useState<ArticleOutlineResult | null>(null)
  const [mobileView, setMobileView] = useState<'edit' | 'preview'>('edit')
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  // 编辑面板草稿 + 已花算力生成的标题候选 / 大纲：切页、刷新后都恢复，不用重新调用 AI
  const uiDraftKey = `article:${project.id}:ui`
  const { snapshotRef: uiDraftRef } = useDraftSnapshot<ArticleUiDraft>(
    uiDraftKey,
    { panel, rewriteMode, customInstruction, draftLength, draftPrompt, imagePrompt, candidates, outline, mobileView },
    {
      label: '文章工作台 · 编辑状态与 AI 结果',
      onRestore: stored => {
        if (stored.panel === null || stored.panel === 'rewrite' || stored.panel === 'draft' || stored.panel === 'image' || stored.panel === 'outline') {
          setPanel(stored.panel ?? null)
        }
        if (stored.rewriteMode === 'polish' || stored.rewriteMode === 'expand' || stored.rewriteMode === 'condense') {
          setRewriteMode(stored.rewriteMode)
        }
        if (typeof stored.customInstruction === 'string') setCustomInstruction(stored.customInstruction)
        if (stored.draftLength === 'short' || stored.draftLength === 'medium' || stored.draftLength === 'long') {
          setDraftLength(stored.draftLength)
        }
        if (typeof stored.draftPrompt === 'string') setDraftPrompt(stored.draftPrompt)
        if (typeof stored.imagePrompt === 'string') setImagePrompt(stored.imagePrompt)
        if (Array.isArray(stored.candidates)) {
          setCandidates(stored.candidates.filter((item): item is string => typeof item === 'string'))
        }
        if (stored.outline && typeof stored.outline === 'object' && Array.isArray(stored.outline.sections)) {
          setOutline(stored.outline)
        }
        if (stored.mobileView === 'edit' || stored.mobileView === 'preview') setMobileView(stored.mobileView)
      },
    }
  )
  const persistUi = (patch: Partial<ArticleUiDraft>) => {
    persistDraftNow(uiDraftKey, { ...uiDraftRef.current, ...patch }, '文章工作台 · 编辑状态与 AI 结果')
  }

  const markdown = project.master.markdown || ''
  const assets = project.master.assets || []
  const revisions = useMemo(() => readRevisions(project), [project])
  const canUndo = revisions.some(revision => !revision.undone)
  const coverAssetId = (project.meta as Record<string, unknown> | undefined)?.coverAssetId
  const previewHtml = useMemo(() => renderMarkdown(resolveAssets(markdown, assets)), [markdown, assets])
  const wordCount = useMemo(() => chineseCount(markdown), [markdown])

  const meta = (project.meta || {}) as Record<string, unknown>
  const platform = typeof meta.platform === 'string' ? meta.platform : ''
  const hotContext = (meta.hotContext as HotContext | undefined) || undefined
  const knowledgeScope = meta.knowledgeScope as Record<string, unknown> | undefined
  const templateSnapshot = meta.templateSnapshot as
    | { name: string; kind?: ViralTemplate['kind']; formula: string; example?: string }
    | undefined
  const projectLength: DraftLength =
    meta.length === 'short' || meta.length === 'long' || meta.length === 'medium' ? meta.length : 'medium'

  async function callAI<T>(payload: Record<string, unknown>): Promise<T> {
    const response = await chrome.runtime.sendMessage({
      type: 'AI_TASK',
      payload: {
        projectId: project.id,
        ...(knowledgeScope ? { knowledgeScope } : {}),
        ...payload,
      },
    })
    if (!response?.ok) throw new Error(response?.error || 'AI 调用失败')
    return response.data as T
  }

  async function persist(next: ContentProject): Promise<ContentProject | null> {
    const saved = await onPersist(next)
    return saved
  }

  // ── Markdown 快捷编辑（加粗 / 标题 / 列表 / 引用 / 链接 / 表格等）─────────
  type MdAction =
    | 'bold' | 'italic' | 'strike'
    | 'h1' | 'h2' | 'h3'
    | 'quote' | 'ul' | 'ol'
    | 'hr' | 'link' | 'image' | 'code' | 'table'

  const applyMarkdown = (action: MdAction) => {
    const textarea = textareaRef.current
    const value = markdown
    const start = textarea?.selectionStart ?? value.length
    const end = textarea?.selectionEnd ?? value.length
    const selected = value.slice(start, end)

    const commit = (nextValue: string, selStart: number, selEnd: number) => {
      onChange({ ...project, master: { ...project.master, markdown: nextValue } })
      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(selStart, selEnd)
      })
    }

    const wrap = (before: string, after: string, placeholder: string) => {
      const content = selected || placeholder
      const next = value.slice(0, start) + before + content + after + value.slice(end)
      const innerStart = start + before.length
      commit(next, innerStart, innerStart + content.length)
    }

    const insertBlock = (block: string, selectText?: string) => {
      const needsBreak = start > 0 && value[start - 1] !== '\n'
      const prefix = needsBreak ? '\n\n' : ''
      const suffix = end < value.length && value[end] !== '\n' ? '\n\n' : '\n'
      const insert = prefix + block + suffix
      const next = value.slice(0, start) + insert + value.slice(end)
      const selectFrom = start + prefix.length
      if (selectText) {
        const idx = insert.indexOf(selectText)
        if (idx >= 0) commit(next, start + idx, start + idx + selectText.length)
        else commit(next, start + insert.length, start + insert.length)
      } else {
        commit(next, start + insert.length, start + insert.length)
      }
    }

    const linePrefix = (kind: 'h1' | 'h2' | 'h3' | 'quote' | 'ul' | 'ol') => {
      const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1
      const rawLineEnd = value.indexOf('\n', end)
      const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd
      const block = value.slice(lineStart, lineEnd)
      const lines = block.split('\n')
      const nonEmpty = lines.filter(line => line.trim().length > 0)
      const target = nonEmpty.length ? nonEmpty : ['']
      let nextLines: string[]
      if (kind === 'ul') {
        const all = target.every(line => /^\s*[-*+]\s+/.test(line))
        nextLines = lines.map(line => {
          if (!line.trim()) return line
          return all ? line.replace(/^(\s*)[-*+]\s+/, '$1') : `- ${line.replace(/^(\s*)(\d+\.\s+|[-*+]\s+)/, '$1')}`
        })
      } else if (kind === 'ol') {
        const all = target.every(line => /^\s*\d+\.\s+/.test(line))
        let i = 0
        nextLines = lines.map(line => {
          if (!line.trim()) return line
          if (all) return line.replace(/^(\s*)\d+\.\s+/, '$1')
          i += 1
          return `${i}. ${line.replace(/^(\s*)(\d+\.\s+|[-*+]\s+)/, '$1')}`
        })
      } else if (kind === 'quote') {
        const all = target.every(line => /^\s*>\s?/.test(line))
        nextLines = lines.map(line => {
          if (!line.trim()) return line
          return all ? line.replace(/^(\s*)>\s?/, '$1') : `> ${line}`
        })
      } else {
        const level = kind === 'h1' ? 1 : kind === 'h2' ? 2 : 3
        const hashes = '#'.repeat(level)
        const all = target.every(line => new RegExp(`^\\s*${hashes}\\s+`).test(line))
        nextLines = lines.map(line => {
          if (!line.trim()) return line
          const stripped = line.replace(/^(\s*)#{1,6}\s+/, '$1')
          return all ? stripped : `${hashes} ${stripped}`
        })
      }
      const nextBlock = nextLines.join('\n')
      const next = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd)
      commit(next, lineStart + nextBlock.length, lineStart + nextBlock.length)
    }

    switch (action) {
      case 'bold':
        wrap('**', '**', '粗体文字')
        break
      case 'italic':
        wrap('*', '*', '斜体文字')
        break
      case 'strike':
        wrap('~~', '~~', '删除线文字')
        break
      case 'h1':
      case 'h2':
      case 'h3':
      case 'quote':
      case 'ul':
      case 'ol':
        linePrefix(action)
        break
      case 'hr':
        insertBlock('---')
        break
      case 'link': {
        const label = selected || '链接文字'
        const insert = `[${label}](https://)`
        const next = value.slice(0, start) + insert + value.slice(end)
        const urlStart = start + label.length + 3
        commit(next, urlStart, urlStart + 'https://'.length)
        break
      }
      case 'image': {
        const alt = selected || '配图描述'
        const insert = `![${alt}](https://)`
        const next = value.slice(0, start) + insert + value.slice(end)
        const urlStart = start + alt.length + 4
        commit(next, urlStart, urlStart + 'https://'.length)
        break
      }
      case 'code': {
        if (selected && !selected.includes('\n')) {
          wrap('`', '`', '代码')
        } else {
          const content = selected || '代码块'
          const insert = `\`\`\`\n${content}\n\`\`\``
          const next = value.slice(0, start) + insert + value.slice(end)
          const innerStart = start + 4
          commit(next, innerStart, innerStart + content.length)
        }
        break
      }
      case 'table':
        insertBlock('| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |', '列 1')
        break
    }
  }

  const mdTools: Array<{ action: MdAction; label: string; icon: typeof Bold }> = [
    { action: 'bold', label: '加粗 **文字**', icon: Bold },
    { action: 'italic', label: '斜体 *文字*', icon: Italic },
    { action: 'strike', label: '删除线 ~~文字~~', icon: Strikethrough },
    { action: 'h1', label: '一级标题 #', icon: Heading1 },
    { action: 'h2', label: '二级标题 ##', icon: Heading2 },
    { action: 'h3', label: '三级标题 ###', icon: Heading3 },
    { action: 'quote', label: '引用 >', icon: Quote },
    { action: 'ul', label: '无序列表 -', icon: List },
    { action: 'ol', label: '有序列表 1.', icon: ListOrdered },
    { action: 'hr', label: '分割线 ---', icon: Minus },
    { action: 'link', label: '链接 [文字](地址)', icon: Link2 },
    { action: 'image', label: '图片 ![描述](地址)', icon: ImageIcon },
    { action: 'code', label: '代码', icon: Code },
    { action: 'table', label: '表格', icon: Table },
  ]

  // ── 改写 ────────────────────────────────────────────────
  const runRewrite = async (mode: RewriteMode | 'custom') => {
    if (busy) return
    const content = markdown
    if (!content.trim()) {
      setError('正文为空：先写一点内容，或点「AI 出稿」')
      return
    }
    setBusy('rewrite')
    setError('')
    try {
      let result = ''
      if (mode === 'custom') {
        const instruction = customInstruction.trim()
        if (!instruction) throw new Error('先写下改写指令，例如「把语气改得更口语，适合小红书」')
        const text = await callAI<string>({
          type: 'chat',
          system:
            '你是资深中文内容编辑。按用户指令改写正文：保留 Markdown 结构、事实与数据不变，只输出改写后的正文，不要解释、不要用代码块包裹整篇。',
          maxTokens: 6000,
          messages: [
            { role: 'user', content: `改写指令：${instruction}\n\n【标题】${project.title || ''}\n\n【正文】\n${content}` },
          ],
        })
        result = String(text || '')
          .replace(/^```(?:markdown|md)?\s*/i, '')
          .replace(/```\s*$/, '')
          .trim()
      } else {
        const text = await callAI<string>({ type: 'rewrite', content, mode, title: project.title || undefined })
        result = String(text || '').trim()
      }
      if (!result) throw new Error('AI 没有返回改写结果')
      const withRev = pushRevision(project, mode === 'custom' ? 'rewrite-custom' : `rewrite-${mode}`)
      const saved = await persist({ ...withRev, master: { ...withRev.master, markdown: result } })
      if (!saved) return
      void recordPreferenceSample({
        taskType: 'rewrite',
        projectId: project.id,
        original: content,
        final: result,
        accepted: true,
      }).catch(() => undefined)
      setNotice({ kind: 'ok', text: '已改写正文（可点「撤销 AI 操作」回退）' })
      setPanel(null)
      setCustomInstruction('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // ── AI 出稿（覆盖正文前确认，记 revision）──────────────────
  const runDraft = async () => {
    if (busy) return
    const prompt = draftPrompt.trim() || project.title.trim()
    if (!prompt) {
      setError('填一个出稿提示词，或先给文章起标题')
      return
    }
    if (markdown.trim() && !window.confirm('AI 出稿会覆盖当前正文（旧正文会存入撤销快照），继续？')) return
    setBusy('draft')
    setError('')
    try {
      const draft = await callAI<DraftResult>({
        type: 'draft',
        prompt,
        title: project.title || undefined,
        length: draftLength,
      })
      if (!draft?.markdown) throw new Error('AI 没有返回可用正文')
      const withRev = pushRevision(project, 'draft')
      const saved = await persist({ ...withRev, master: { ...withRev.master, markdown: draft.markdown } })
      if (!saved) return
      void recordPreferenceSample({
        taskType: 'draft',
        projectId: project.id,
        original: markdown,
        final: draft.markdown,
        accepted: true,
      }).catch(() => undefined)
      setNotice({ kind: 'ok', text: 'AI 已出稿，旧正文已存入撤销快照' })
      setPanel(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // ── 标题候选（换一批复用 title 任务；标题力分由 TitleCandidates 计算）──
  const runTitles = async () => {
    if (busy) return
    const base = project.title.trim() || project.summary?.trim() || ''
    if (!base) {
      setError('先给文章起标题或写摘要，AI 才能给候选')
      return
    }
    setBusy('titles')
    setError('')
    try {
      const titles = await callAI<string[]>({
        type: 'title',
        title: base,
        platform: platform || 'zhihu',
        maxLen: 30,
      })
      const list = (titles || []).filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      if (!list.length) throw new Error('AI 没有返回标题候选')
      const nextCandidates = list.slice(0, 5)
      setCandidates(nextCandidates)
      persistUi({ candidates: nextCandidates })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const pickTitle = async (title: string) => {
    if (title === project.title) return
    const original = project.title
    const withRev = pushRevision(project, 'title')
    const saved = await persist({ ...withRev, title })
    if (!saved) return
    void recordPreferenceSample({
      taskType: 'title',
      projectId: project.id,
      original,
      final: title,
      accepted: true,
    }).catch(() => undefined)
  }

  // ── 摘要 / 标签 ────────────────────────────────────────
  const runSummary = async () => {
    if (busy) return
    if (!markdown.trim()) {
      setError('正文为空，先生成或写一点内容')
      return
    }
    setBusy('summary')
    setError('')
    try {
      const summary = await callAI<string>({ type: 'summary', content: markdown.slice(0, 6000), maxLength: 140 })
      const text = String(summary || '').trim()
      if (!text) throw new Error('AI 没有返回摘要')
      const original = project.summary || ''
      const withRev = pushRevision(project, 'summary')
      const saved = await persist({ ...withRev, summary: text })
      if (!saved) return
      void recordPreferenceSample({
        taskType: 'summary',
        projectId: project.id,
        original,
        final: text,
        accepted: true,
      }).catch(() => undefined)
      setNotice({ kind: 'ok', text: '已生成摘要（旧摘要已存入撤销快照）' })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const runTags = async () => {
    if (busy) return
    if (!markdown.trim()) {
      setError('正文为空，先生成或写一点内容')
      return
    }
    setBusy('tags')
    setError('')
    try {
      const tags = await callAI<string[]>({
        type: 'tags',
        content: markdown.slice(0, 6000),
        platform: platform || 'zhihu',
      })
      const list = (tags || []).filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0).slice(0, 6)
      if (!list.length) throw new Error('AI 没有返回标签')
      const original = (project.tags || []).join(' ')
      const withRev = pushRevision(project, 'tags')
      const saved = await persist({ ...withRev, tags: list })
      if (!saved) return
      void recordPreferenceSample({
        taskType: 'tags',
        projectId: project.id,
        original,
        final: list.join(' '),
        accepted: true,
      }).catch(() => undefined)
      setNotice({ kind: 'ok', text: '已更新标签' })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // ── 配图（AI 生图 / 本地上传 → 资产 + 正文短链）──────────────
  const runImage = async () => {
    if (busy) return
    const prompt =
      imagePrompt.trim() ||
      `${project.title || '文章'}配图：${(project.summary || '').slice(0, 50) || '简洁、有质感的编辑配图'}`
    setBusy('image')
    setError('')
    try {
      const result = await callAI<{ dataUrl: string }>({ type: 'image', prompt, size: '1024x1024' })
      if (!result?.dataUrl) throw new Error('生图接口没有返回图片')
      const { project: withAsset, asset } = addAsset(project, { dataUrl: result.dataUrl, prompt, kind: 'inline' })
      const next: ContentProject = {
        ...withAsset,
        master: {
          ...withAsset.master,
          markdown: appendAssetToMarkdown(
            withAsset.master.markdown || '',
            asset.id,
            (project.title || '配图').slice(0, 16)
          ),
        },
      }
      const saved = await persist(next)
      if (!saved) return
      setNotice({ kind: 'ok', text: '已生成配图并插入正文末尾（可拖动位置或设为封面）' })
      setImagePrompt('')
      setPanel(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const onPickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || busy) return
    setBusy('image')
    setError('')
    try {
      const dataUrl = await fileToDataUrl(file)
      const { project: withAsset, asset } = addAsset(project, { dataUrl, kind: 'inline' })
      const alt = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 16) || '配图'
      const next: ContentProject = {
        ...withAsset,
        master: {
          ...withAsset.master,
          markdown: appendAssetToMarkdown(withAsset.master.markdown || '', asset.id, alt),
        },
      }
      const saved = await persist(next)
      if (saved) setNotice({ kind: 'ok', text: '已插入本地图片' })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const insertAsset = async (asset: ContentAsset) => {
    const next: ContentProject = {
      ...project,
      master: { ...project.master, markdown: appendAssetToMarkdown(markdown, asset.id, '配图') },
    }
    await persist(next)
  }

  const makeCover = async (assetId: string) => {
    const saved = await persist(setCoverAsset(project, assetId))
    if (saved) setNotice({ kind: 'ok', text: '已设为封面（发布与导出时优先使用）' })
  }

  const dropAsset = async (assetId: string) => {
    if (!window.confirm('删除这张配图？正文里的引用会一并移除。')) return
    const cleaned = markdown
      .split('\n')
      .filter(line => !line.includes(`ugaeo-asset://${assetId}`))
      .join('\n')
    const removed = removeAsset(project, assetId)
    const next: ContentProject = {
      ...removed,
      master: { ...removed.master, markdown: cleaned },
    }
    await persist(next)
  }

  // ── 大纲（先看大纲 → 可编辑 → 按大纲重写）──────────────────
  const runOutline = async () => {
    if (busy) return
    if (outline) {
      setPanel('outline')
      return
    }
    if (!project.title.trim()) {
      setError('先给文章起标题，再生成大纲')
      return
    }
    setBusy('outline')
    setError('')
    try {
      const result = await callAI<ArticleOutlineResult>({
        type: 'articleOutline',
        topic: project.title.trim(),
        title: project.title || undefined,
        ...(templateSnapshot
          ? {
              template: {
                name: templateSnapshot.name,
                ...(templateSnapshot.kind ? { kind: templateSnapshot.kind } : {}),
                formula: templateSnapshot.formula,
                ...(templateSnapshot.example ? { example: templateSnapshot.example } : {}),
              },
            }
          : {}),
        ...(platform ? { platform } : {}),
        ...(hotContext ? { hotContext } : {}),
      })
      if (!result?.sections?.length) throw new Error('AI 没有返回可用大纲')
      setOutline(result)
      persistUi({ outline: result, panel: 'outline' })
      setPanel('outline')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const patchOutlineSection = (index: number, patch: { heading?: string; points?: string[] }) => {
    setOutline(current =>
      current
        ? { ...current, sections: current.sections.map((section, i) => (i === index ? { ...section, ...patch } : section)) }
        : current
    )
  }

  const addOutlineSection = () => {
    setOutline(current =>
      current ? { ...current, sections: [...current.sections, { heading: '', points: [] }] } : current
    )
  }

  const removeOutlineSection = (index: number) => {
    setOutline(current =>
      current ? { ...current, sections: current.sections.filter((_, i) => i !== index) } : current
    )
  }

  const runRewriteFromOutline = async () => {
    if (busy) return
    const sections = (outline?.sections || []).filter(section => section.heading.trim())
    if (!sections.length) {
      setError('大纲至少保留一个带小节标题的章节')
      return
    }
    if (markdown.trim() && !window.confirm('按大纲重写会覆盖当前正文（旧正文会存入撤销快照），继续？')) return
    setBusy('outline-rewrite')
    setError('')
    try {
      const outlineLines = sections.map(section => {
        const points = section.points.map(point => point.trim()).filter(Boolean)
        return `${section.heading.trim()}${points.length ? `：${points.join('；')}` : ''}`
      })
      if (outline?.cta?.trim()) outlineLines.push(`结尾行动引导：${outline.cta.trim()}`)
      const result = await callAI<ArticlePipelineResult>({
        type: 'illustrated',
        topic: project.title.trim() || sections[0].heading,
        length: projectLength,
        outline: outlineLines,
        titles: false,
        ...(platform ? { platform } : {}),
        ...(hotContext ? { hotContext } : {}),
        ...(templateSnapshot
          ? {
              template: {
                name: templateSnapshot.name,
                ...(templateSnapshot.kind ? { kind: templateSnapshot.kind } : {}),
                formula: templateSnapshot.formula,
                ...(templateSnapshot.example ? { example: templateSnapshot.example } : {}),
              },
            }
          : {}),
      })
      if (!result?.markdown) throw new Error('AI 没有返回正文')
      const withRev = pushRevision(project, 'outline')
      const next: ContentProject = {
        ...withRev,
        ...(!project.title.trim() && result.title ? { title: result.title } : {}),
        master: { ...withRev.master, markdown: result.markdown },
        ...(!project.summary && result.summary ? { summary: result.summary } : {}),
        ...(!project.tags.length && result.tags?.length ? { tags: result.tags } : {}),
      }
      const saved = await persist(next)
      if (!saved) return
      setNotice({ kind: 'ok', text: '已按大纲重写正文（旧正文已存入撤销快照）' })
      setPanel(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // ── 撤销 AI 操作（配图不回滚）──────────────────────────────
  const undo = async () => {
    if (busy) return
    const result = undoLastRevision(project)
    if (!result) {
      setNotice({ kind: 'info', text: '没有可撤销的 AI 操作' })
      return
    }
    setBusy('undo')
    setError('')
    try {
      const before = markdown
      const saved = await persist(result.project)
      if (!saved) return
      void recordPreferenceSample({
        taskType: 'undo',
        projectId: project.id,
        original: before,
        final: result.project.master.markdown || '',
        accepted: false,
      }).catch(() => undefined)
      setNotice({ kind: 'ok', text: '已撤销上一份快照（配图与封面不回滚）' })
    } finally {
      setBusy(null)
    }
  }

  const aiDisabled = !aiReady || busy !== null
  const btn = 'uga-btn-secondary px-2 py-1 text-[11px]'
  const activeBtn = 'border-primary/60 text-primary'

  return (
    <div className="space-y-3">
      {/* 工具栏 */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <button
          type="button"
          className={`${btn} ${panel === 'rewrite' ? activeBtn : ''}`}
          disabled={aiDisabled}
          onClick={() => setPanel(panel === 'rewrite' ? null : 'rewrite')}
        >
          改写 ▾
        </button>
        <button
          type="button"
          className={`${btn} ${panel === 'draft' ? activeBtn : ''}`}
          disabled={aiDisabled}
          onClick={() => setPanel(panel === 'draft' ? null : 'draft')}
        >
          AI 出稿
        </button>
        <button type="button" className={btn} disabled={aiDisabled} onClick={() => void runTitles()}>
          {busy === 'titles' ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
          换一批标题
        </button>
        <button type="button" className={btn} disabled={aiDisabled} onClick={() => void runSummary()}>
          {busy === 'summary' ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
          AI 摘要
        </button>
        <button type="button" className={btn} disabled={aiDisabled} onClick={() => void runTags()}>
          {busy === 'tags' ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
          AI 标签
        </button>
        <button
          type="button"
          className={`${btn} ${panel === 'image' ? activeBtn : ''}`}
          disabled={aiDisabled}
          onClick={() => setPanel(panel === 'image' ? null : 'image')}
        >
          <ImageIcon className="h-3 w-3" /> 配图
        </button>
        <button
          type="button"
          className={`${btn} ${panel === 'outline' ? activeBtn : ''}`}
          disabled={busy !== null}
          onClick={() => void runOutline()}
        >
          {busy === 'outline' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
          先看大纲
        </button>
        <button type="button" className={btn} disabled={busy !== null || !canUndo} onClick={() => void undo()} title="恢复上一份 AI 操作前的文本快照（配图不回滚）">
          {busy === 'undo' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Undo2 className="h-3 w-3" />}
          撤销 AI 操作
        </button>
        <span className="ml-auto text-[10.5px] text-muted-foreground">{wordCount} 字 · 快照 {revisions.filter(r => !r.undone).length} 份</span>
      </div>

      {!aiReady && (
        <p className="text-[10.5px] leading-relaxed text-amber-700">
          AI 未就绪：到「设置 → AI 设置」填好官方鱼骨API Key 后，可用改写 / 出稿 / 标题候选 / 摘要 / 标签 / 配图 / 大纲。
        </p>
      )}
      {error && <p className="text-[11px] text-red-600">{error}</p>}

      {/* 标题候选 */}
      {candidates.length > 0 && (
        <div className="space-y-1">
          <TitleCandidates titles={candidates} current={project.title} onPick={title => void pickTitle(title)} />
          <button type="button" className="text-[10.5px] text-muted-foreground hover:text-foreground" onClick={() => setCandidates([])}>
            收起候选
          </button>
        </div>
      )}

      {/* 改写面板 */}
      {panel === 'rewrite' && (
        <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(REWRITE_LABELS) as RewriteMode[]).map(mode => (
              <button
                key={mode}
                type="button"
                className={`uga-btn-secondary px-2 py-1 text-[11px] ${rewriteMode === mode ? activeBtn : ''}`}
                disabled={aiDisabled}
                onClick={() => {
                  setRewriteMode(mode)
                  void runRewrite(mode)
                }}
              >
                {busy === 'rewrite' ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                {REWRITE_LABELS[mode]}
              </button>
            ))}
            <span className="text-muted-foreground">或自定义指令：</span>
            <input
              className="uga-input h-7 min-w-[180px] flex-1 text-[11px]"
              placeholder="例如：改得更口语，适合小红书"
              value={customInstruction}
              onChange={event => setCustomInstruction(event.target.value)}
            />
            <button
              type="button"
              className="uga-btn-primary h-7 px-2 text-[11px]"
              disabled={aiDisabled || !customInstruction.trim()}
              onClick={() => void runRewrite('custom')}
            >
              {busy === 'rewrite' ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              按指令改写
            </button>
          </div>
          <p className="text-[10px] text-muted-foreground">改写作用于全文；操作前自动存一份文本快照（最多 10 份），可随时「撤销 AI 操作」。</p>
        </div>
      )}

      {/* AI 出稿面板 */}
      {panel === 'draft' && (
        <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              className="uga-input h-7 w-40 text-[11px]"
              value={draftLength}
              onChange={event => setDraftLength(event.target.value as DraftLength)}
            >
              {DRAFT_LENGTHS.map(item => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
            <input
              className="uga-input h-7 min-w-[200px] flex-1 text-[11px]"
              placeholder="出稿提示词（留空 = 用当前标题）：例如「写一篇给新手看的 SEO 入门」"
              value={draftPrompt}
              onChange={event => setDraftPrompt(event.target.value)}
            />
            <button
              type="button"
              className="uga-btn-primary h-7 px-2 text-[11px]"
              disabled={aiDisabled}
              onClick={() => void runDraft()}
            >
              {busy === 'draft' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
              生成并覆盖正文
            </button>
          </div>
          <p className="text-[10px] text-muted-foreground">覆盖前会确认一次；旧正文自动存入撤销快照。标题与摘要不会被覆盖。</p>
        </div>
      )}

      {/* 配图面板 */}
      {panel === 'image' && (
        <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              className="uga-input h-7 min-w-[220px] flex-1 text-[11px]"
              placeholder="AI 配图画面描述（留空 = 按标题自动生成）"
              value={imagePrompt}
              onChange={event => setImagePrompt(event.target.value)}
            />
            <button
              type="button"
              className="uga-btn-primary h-7 px-2 text-[11px]"
              disabled={aiDisabled}
              onClick={() => void runImage()}
            >
              {busy === 'image' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
              AI 生成配图
            </button>
            <button
              type="button"
              className="uga-btn-secondary h-7 px-2 text-[11px]"
              disabled={busy !== null}
              onClick={() => fileInputRef.current?.click()}
            >
              上传本地图片
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={event => void onPickFile(event)}
            />
          </div>
          <p className="text-[10px] text-muted-foreground">
            图片以 dataURL 存本机项目资产，正文用 <code className="rounded bg-muted px-1">ugaeo-asset://id</code> 短链引用；预览、导出、发布前自动解析为可显示的图片。
          </p>
        </div>
      )}

      {/* 大纲面板 */}
      {panel === 'outline' && outline && (
        <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5 text-[11px]">
          <div className="flex items-center justify-between">
            <p className="font-medium">大纲（可编辑后再生成正文）</p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="text-[10.5px] text-muted-foreground hover:text-foreground"
                onClick={() => setOutline(null)}
              >
                清空重新生成
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {outline.sections.map((section, index) => (
              <div key={index} className="grid gap-1.5 rounded border bg-background p-2 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)_auto]">
                <input
                  className="uga-input h-7 text-[11px]"
                  placeholder={`第 ${index + 1} 节标题`}
                  value={section.heading}
                  onChange={event => patchOutlineSection(index, { heading: event.target.value })}
                />
                <textarea
                  className="uga-input min-h-7 text-[11px]"
                  placeholder="要点，每行一条"
                  value={section.points.join('\n')}
                  onChange={event =>
                    patchOutlineSection(index, {
                      points: event.target.value.split('\n').map(line => line.trim()).filter(Boolean),
                    })
                  }
                />
                <button
                  type="button"
                  className="text-[10.5px] text-muted-foreground hover:text-red-600"
                  onClick={() => removeOutlineSection(index)}
                  title="删除这一节"
                >
                  删
                </button>
              </div>
            ))}
          </div>
          <input
            className="uga-input h-7 text-[11px]"
            placeholder="结尾行动引导（可选）"
            value={outline.cta}
            onChange={event => setOutline({ ...outline, cta: event.target.value })}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" className="uga-btn-secondary h-7 px-2 text-[11px]" onClick={addOutlineSection}>
              + 加一节
            </button>
            <button
              type="button"
              className="uga-btn-primary ml-auto h-7 px-2 text-[11px]"
              disabled={aiDisabled}
              onClick={() => void runRewriteFromOutline()}
            >
              {busy === 'outline-rewrite' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
              按大纲重写正文
            </button>
          </div>
        </div>
      )}

      {/* 窄屏 Tab */}
      <div className="flex w-fit items-center gap-1 rounded-lg border bg-muted/30 p-0.5 text-[11px] xl:hidden">
        <button
          type="button"
          className={`rounded-md px-2.5 py-1 ${mobileView === 'edit' ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}
          onClick={() => setMobileView('edit')}
        >
          编辑
        </button>
        <button
          type="button"
          className={`rounded-md px-2.5 py-1 ${mobileView === 'preview' ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}
          onClick={() => setMobileView('preview')}
        >
          预览
        </button>
      </div>

      {/* 双栏：编辑 + 预览 */}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className={`${mobileView === 'edit' ? 'block' : 'hidden'} xl:block`}>
          {/* Markdown 快捷工具栏：对选中文字 / 当前行生效，不改变已有内容 */}
          <div className="mb-1.5 flex flex-wrap items-center gap-0.5 rounded-lg border bg-muted/30 p-1">
            {mdTools.map((tool, index) => {
              const Icon = tool.icon
              const divider = index === 2 || index === 5 || index === 9 || index === 11
              return (
                <span key={tool.action} className="flex items-center">
                  {divider && <span className="mx-0.5 h-4 w-px bg-border" />}
                  <button
                    type="button"
                    title={tool.label}
                    aria-label={tool.label}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => applyMarkdown(tool.action)}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                </span>
              )
            })}
            <span className="ml-auto hidden pr-1 text-[10px] text-muted-foreground sm:inline">
              选中文字后点按钮即可套用格式
            </span>
          </div>
          <textarea
            ref={textareaRef}
            className="uga-input min-h-[520px] font-mono text-[12px] leading-relaxed"
            value={markdown}
            placeholder="Markdown 正文（可用 ## 分节、![配图](图片链接) 插图）"
            onChange={event => onChange({ ...project, master: { ...project.master, markdown: event.target.value } })}
          />
        </div>
        <div className={`${mobileView === 'preview' ? 'block' : 'hidden'} xl:block`}>
          <div
            className="h-[560px] overflow-y-auto rounded-lg border bg-background p-4 text-sm leading-relaxed"
            dangerouslySetInnerHTML={{
              __html: previewHtml || '<p class="text-xs text-muted-foreground">正文预览会显示在这里</p>',
            }}
          />
        </div>
      </div>

      {/* 配图资产区 */}
      {assets.length > 0 && (
        <div className="rounded-lg border p-2.5">
          <p className="mb-1.5 text-[10.5px] text-muted-foreground">
            配图资产（{assets.length}）：正文用 ugaeo-asset:// 引用，预览 / 导出 / 发布时自动解析；配图与封面不随「撤销 AI 操作」回滚。
          </p>
          <div className="flex flex-wrap gap-2">
            {assets.map(asset => {
              const isCover = asset.id === coverAssetId || (!coverAssetId && asset.kind === 'cover')
              return (
                <div key={asset.id} className="w-32 rounded border p-1 text-[10px]">
                  <img src={asset.dataUrl} alt={asset.prompt || '配图'} className="h-16 w-full rounded object-cover" />
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <button type="button" className="text-primary hover:underline" onClick={() => void insertAsset(asset)}>
                      插入
                    </button>
                    <button
                      type="button"
                      className={isCover ? 'text-emerald-700' : 'text-primary hover:underline'}
                      onClick={() => void makeCover(asset.id)}
                    >
                      {isCover ? '封面 ✓' : '设为封面'}
                    </button>
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-red-600"
                      onClick={() => void dropAsset(asset.id)}
                    >
                      删除
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
