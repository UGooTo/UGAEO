import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { GalleryHorizontal, PenLine } from 'lucide-react'
import { useConsoleStore } from '../lib/store'
import { EditArticleModal } from '../components/EditArticleModal'
import { ArticlePipelinePanel, type IllustratedDraft } from '../components/ArticlePipelinePanel'
import { ImageTextEditor } from '../components/ImageTextEditor'
import { saveAIArticle } from '../../lib/ai-article-store'
import type { Article } from '../lib/types'

type ComposeMode = 'article' | 'imagetext'

const MODES: Array<{
  id: ComposeMode
  title: string
  desc: string
  icon: typeof PenLine
}> = [
  {
    id: 'article',
    title: '创作文章',
    desc: '长文 + 插图，适合公众号 / 头条 / 知乎这类正文流',
    icon: PenLine,
  },
  {
    id: 'imagetext',
    title: '创作图文',
    desc: '图片 + 文案，适合小红书 / 小绿书 / 抖音图文',
    icon: GalleryHorizontal,
  },
]

/**
 * AI 创作
 *
 * 顶部两个模式按钮（整体绿色填充 = 选中，浅绿 = 未选中），切换两套编辑器：
 * - 文章：AI 生成带插图文章 + 常驻编辑器，保存后直接跳到「发布」页；
 * - 图文：卡片编辑器 + 实时体检，同样保存后去「发布」页。
 *
 * 「待同步文章」已移到发布页的「本次发布」里（三条来源之一），
 * 这一页只做创作，不再兼职内容中转站。
 */
export function ComposePage() {
  const navigate = useNavigate()
  const { article, selectedPlatforms, publishMode, setArticle } = useConsoleStore()

  const [mode, setMode] = useState<ComposeMode>('article')

  /** 编辑器的内容来自哪条线：AI 文章保存回 AI 草稿，其余回「网页/原文」 */
  const [editorSource, setEditorSource] = useState<'web' | 'ai'>('web')

  /** 递增即让编辑器重新读取 initialArticle；内嵌时没有 open 变化可用 */
  const [editorKey, setEditorKey] = useState(0)
  const [editorSeed, setEditorSeed] = useState<Article | null>(article)

  const loadIntoEditor = (seed: Article | null, source: 'web' | 'ai' = 'web') => {
    setEditorSeed(seed)
    setEditorSource(source)
    setEditorKey(k => k + 1)
  }

  /**
   * 首次拿到文章时自动填进编辑器
   *
   * 刷新页面时 store 里的文章是 boot() 异步从 storage 取回来的：首帧 article 还是
   * null，编辑器会停成空白。这里只在「第一次从无到有」时补一次，之后等用户点载入 ——
   * 否则用户正在写新稿时旧文章恢复过来会把内容盖掉。
   */
  const autoLoadedRef = useRef(false)
  useEffect(() => {
    if (autoLoadedRef.current || !article) return
    autoLoadedRef.current = true
    loadIntoEditor(article)
  }, [article])

  /** AI 流水线的产出进编辑器，同时留一份在 AI 草稿（发布页第二条线） */
  const applyIllustrated = (draft: IllustratedDraft) => {
    const next: Article = {
      title: draft.title,
      summary: draft.summary,
      markdown: draft.markdown,
      content: draft.markdown,
      tags: draft.tags,
      imageCount: (draft.markdown.match(/!\[[^\]]*\]\([^)]+\)/g) || []).length,
    }
    void saveAIArticle(next)
    loadIntoEditor(next, 'ai')
  }

  /**
   * 保存后直接去发布页
   *
   * 用户点保存的心智是「这篇定了，去发」；留在创作页只会让人再找一次入口。
   */
  const handleSave = (next: Article) => {
    setArticle(next)
    if (editorSource === 'ai') void saveAIArticle(next)
    navigate('/sync')
  }

  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-5">
      {/* 模式切换：整块绿色填充 = 当前，浅绿 = 另一条 */}
      <div className="grid gap-3 sm:grid-cols-2">
        {MODES.map(item => {
          const active = mode === item.id
          const Icon = item.icon
          return (
            <button
              key={item.id}
              onClick={() => setMode(item.id)}
              aria-pressed={active}
              className={`group flex items-start gap-3 rounded-xl border px-4 py-3 text-left transition-all duration-150 ${
                active
                  ? 'border-emerald-600/60 bg-gradient-to-b from-emerald-500 to-emerald-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),inset_0_-1px_0_rgba(0,0,0,0.12),0_6px_14px_-6px_rgba(5,150,105,0.75)] hover:from-emerald-500 hover:to-emerald-600'
                  : 'border-emerald-200 bg-gradient-to-b from-white to-emerald-50 text-emerald-700 shadow-[inset_0_1px_0_#fff,0_1px_2px_rgba(16,185,129,0.12),0_2px_6px_-3px_rgba(16,185,129,0.35)] hover:-translate-y-px hover:border-emerald-300 hover:from-white hover:to-emerald-100/80 active:translate-y-0 active:shadow-[inset_0_1px_0_#fff,0_1px_1px_rgba(16,185,129,0.18)]'
              }`}
            >
              <span
                className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg transition-colors ${
                  active
                    ? 'bg-white/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]'
                    : 'bg-white text-emerald-600 shadow-[0_1px_2px_rgba(16,185,129,0.18)] group-hover:text-emerald-700'
                }`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  {item.title}
                  {active && (
                    <span className="rounded bg-white/25 px-1 py-0.5 text-[10px] font-normal shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]">
                      当前
                    </span>
                  )}
                </span>
                <span
                  className={`mt-0.5 block text-[11px] leading-relaxed ${
                    active ? 'text-white/80' : 'text-emerald-700/70'
                  }`}
                >
                  {item.desc}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      {mode === 'article' ? (
        <>
          <ArticlePipelinePanel onApply={applyIllustrated} />

          <EditArticleModal
            inline
            open
            resetKey={editorKey}
            initialArticle={editorSeed}
            defaultPlatforms={selectedPlatforms}
            defaultMode={publishMode}
            purpose="save"
            platformSelection={false}
            heading="编辑器"
            onSave={handleSave}
            onClose={() => {}}
          />

          <section className="uga-card px-5 py-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-muted-foreground">
              <span>· 正文支持 Markdown，图片可直接粘贴（自动转成内联 dataURL）</span>
              <span>· 按 Ctrl+S 保存后自动跳到「发布」页</span>
              <span>· AI 生成会先存快照，点「撤销 AI 生成」可退回</span>
            </div>
          </section>
        </>
      ) : (
        <ImageTextEditor />
      )}
    </div>
  )
}
