import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Feather,
  FilePlus2,
  FileText,
  GalleryHorizontal,
  Link2,
  Loader2,
  PenLine,
  RefreshCw,
  Send,
} from 'lucide-react'
import { useConsoleStore } from '../lib/store'
import { EditArticleModal } from '../components/EditArticleModal'
import { ArticlePipelinePanel, type IllustratedDraft } from '../components/ArticlePipelinePanel'
import { ImageTextEditor } from '../components/ImageTextEditor'
import { wordCount } from '../lib/format'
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
 * 两条内容线共用一页，顶部两个模式按钮切换：
 * - 文章：待同步文章管理 + 带插图文章生成 + 常驻编辑器；
 * - 图文：图片 + 文案的卡片编辑器（独立草稿存储，不与文章互相覆盖）。
 *
 * 为什么不拆成两个菜单：「创作」是一个心智动作，切菜单会让「我刚才那篇在哪」变成问题；
 * 两种模式的产出物本来就不同（Article vs ImageTextDraft），不存在互相污染。
 */
export function ComposePage() {
  const {
    article,
    selectedPlatforms,
    publishMode,
    setArticle,
    extractFromActiveTab,
    feishuCapture,
    startFeishuCapture,
    cancelFeishuCapture,
  } = useConsoleStore()

  const [mode, setMode] = useState<ComposeMode>('article')

  /** 递增即让编辑器重新读取 initialArticle；内嵌时没有 open 变化可用 */
  const [editorKey, setEditorKey] = useState(0)
  const [editorSeed, setEditorSeed] = useState<Article | null>(article)
  const [extracting, setExtracting] = useState(false)

  const loadIntoEditor = (seed: Article | null) => {
    setEditorSeed(seed)
    setEditorKey(k => k + 1)
  }

  /**
   * 首次拿到文章时自动填进编辑器
   *
   * 刷新页面时 store 里的文章是 boot() 异步从 storage 取回来的：首帧 article 还是
   * null，编辑器会停成空白，用户看到上面卡片有文章、下面却是空的。这里只在
   * 「第一次从无到有」时补一次，之后一律等用户点「载入编辑器」——否则用户正在
   * 写新稿时旧文章恢复过来会把内容盖掉。
   */
  const autoLoadedRef = useRef(false)
  useEffect(() => {
    if (autoLoadedRef.current || !article) return
    autoLoadedRef.current = true
    loadIntoEditor(article)
  }, [article])

  const handleExtract = async () => {
    setExtracting(true)
    try {
      const ok = await extractFromActiveTab()
      if (ok) {
        const latest = useConsoleStore.getState().article
        if (latest) loadIntoEditor(latest)
      }
    } finally {
      setExtracting(false)
    }
  }

  /** AI 流水线的产出直接进编辑器，用户可以接着改，而不是「生成完就定稿」 */
  const applyIllustrated = (draft: IllustratedDraft) => {
    const next: Article = {
      title: draft.title,
      summary: draft.summary,
      markdown: draft.markdown,
      content: draft.markdown,
      tags: draft.tags,
      imageCount: (draft.markdown.match(/!\[[^\]]*\]\([^)]+\)/g) || []).length,
    }
    setArticle(next)
    loadIntoEditor(next)
  }

  const feishuWaiting = feishuCapture.status === 'waiting'

  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-5">
      {/* 模式切换：两个按钮，不做成小页签 */}
      <div className="grid gap-3 sm:grid-cols-2">
        {MODES.map(item => {
          const active = mode === item.id
          const Icon = item.icon
          return (
            <button
              key={item.id}
              onClick={() => setMode(item.id)}
              aria-pressed={active}
              className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                active
                  ? 'border-primary/50 bg-primary/5 shadow-sm'
                  : 'bg-card hover:border-border hover:bg-muted/40'
              }`}
            >
              <span
                className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${
                  active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                }`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  {item.title}
                  {active && <span className="text-[10px] font-normal text-primary">当前</span>}
                </span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">
                  {item.desc}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      {mode === 'article' ? (
        <>
          {/* 待同步文章 */}
          <section className="uga-card p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-medium">待同步文章</h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  写完存在这里，到「发布」页选平台发布
                </p>
              </div>
              <div className="flex gap-1.5">
                <button
                  className="uga-btn-secondary px-2.5 py-1 text-xs"
                  onClick={() => startFeishuCapture()}
                  disabled={feishuWaiting}
                  title="打开飞书云文档，在飞书里编好图文，回到这里就自动带过来"
                >
                  <Feather className="h-3.5 w-3.5" /> 从飞书文档提取
                </button>
                <button
                  className="uga-btn-secondary px-2.5 py-1 text-xs"
                  onClick={() => void handleExtract()}
                  disabled={extracting}
                >
                  {extracting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  从当前页面提取
                </button>
                <button className="uga-btn-secondary px-2.5 py-1 text-xs" onClick={() => loadIntoEditor(null)}>
                  <FilePlus2 className="h-3.5 w-3.5" /> 新建空白
                </button>
              </div>
            </div>

            {feishuWaiting && (
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                <Loader2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 animate-spin text-primary" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">正在等待飞书文档</p>
                  <p className="mt-0.5 leading-relaxed text-muted-foreground">
                    已打开飞书云文档。在飞书里打开任意文档，正文与图片会自动提取到这里（30 分钟内有效）。
                  </p>
                </div>
                <button
                  className="flex-shrink-0 text-muted-foreground hover:text-foreground"
                  onClick={() => cancelFeishuCapture()}
                >
                  取消
                </button>
              </div>
            )}

            {article ? (
              <div className="flex gap-4">
                {article.cover ? (
                  <img src={article.cover} alt="" className="h-20 w-32 flex-shrink-0 rounded-lg object-cover" />
                ) : (
                  <div className="flex h-20 w-32 flex-shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <FileText className="h-6 w-6" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="line-clamp-2 text-sm font-medium">{article.title || '（未命名草稿）'}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {wordCount(article)} 字
                    {article.imageCount ? ` · ${article.imageCount} 张图` : ''}
                    {article.tags?.length ? ` · ${article.tags.join(' / ')}` : ''}
                    {article.platformContents ? ' · 含平台专属版本' : ''}
                  </p>
                  {article.source?.url && (
                    <a
                      href={article.source.url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-xs text-primary hover:underline"
                    >
                      <Link2 className="h-3 w-3 flex-shrink-0" /> 原文
                    </a>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <button
                      className="uga-btn-secondary px-2 py-1 text-xs"
                      onClick={() => loadIntoEditor(article)}
                    >
                      <PenLine className="h-3.5 w-3.5" /> 载入编辑器
                    </button>
                    <button className="uga-btn-ghost px-2 py-1 text-xs" onClick={() => setArticle(null)}>
                      清空
                    </button>
                    <Link
                      to="/sync"
                      className="ml-auto inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                    >
                      <Send className="h-3.5 w-3.5" />
                      去发布
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed px-4 py-8 text-center">
                <p className="text-sm text-muted-foreground">还没有待同步文章</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  用下面的「AI 生成带插图文章」起草，或从当前页面 / 飞书文档提取
                </p>
              </div>
            )}
          </section>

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
            onSave={next => setArticle(next)}
            onClose={() => {}}
          />

          <section className="uga-card px-5 py-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-muted-foreground">
              <span>· 正文支持 Markdown，图片可直接粘贴（自动转成内联 dataURL）</span>
              <span>· 按 Ctrl+S 保存</span>
              <span>· AI 生成会先存快照，点「撤销 AI 生成」可退回</span>
              <span>· 保存后到「发布」页选平台发布</span>
            </div>
          </section>
        </>
      ) : (
        <ImageTextEditor />
      )}
    </div>
  )
}
