import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle2,
  Download,
  Feather,
  FilePlus2,
  FileText,
  ImageIcon,
  Loader2,
  PenLine,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import type { ImageTextDraft } from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { wordCount } from '../lib/format'
import { downloadArticle, downloadImageText } from '../../lib/content-export'
import { loadAIArticle, saveAIArticle } from '../../lib/ai-article-store'
import { loadImageText } from '../../lib/imagetext-store'
import type { Article } from '../lib/types'

type SourceKey = 'web' | 'ai' | 'image'

/**
 * 本次发布：三条并行的内容来源
 *
 * 1. 网页 / 官网 / 飞书提取 → 存在 pendingArticle（也算「已存草稿」）
 * 2. AI 文章 → 存在 aiArticleDraft
 * 3. AI 图文 → 存在 imageTextDraft
 *
 * 三条各存各的，互不覆盖：用户生成一篇 AI 稿，之前抓的那篇不会消失。
 * 选中 1/2 就把内容接到发布链路（store.article），选中 3 只给导出口径 ——
 * 图文的发布接口各家都不一样，这里不假装能一键发。
 */
export function PublishSources() {
  const {
    article,
    setArticle,
    extractFromActiveTab,
    feishuCapture,
    startFeishuCapture,
    cancelFeishuCapture,
    setNotice,
  } = useConsoleStore()

  const [active, setActive] = useState<SourceKey>('web')
  const [webArticle, setWebArticle] = useState<Article | null>(article)
  const [aiDraft, setAiDraft] = useState<Article | null>(null)
  const [imgDraft, setImgDraft] = useState<ImageTextDraft | null>(null)
  const [extracting, setExtracting] = useState(false)

  useEffect(() => {
    loadAIArticle().then(setAiDraft).catch(() => {})
    loadImageText().then(setImgDraft).catch(() => {})
  }, [])

  // 停留在「网页」这一条时，store 里的最新内容就是它
  useEffect(() => {
    if (active === 'web') setWebArticle(article)
  }, [article, active])

  const web = active === 'web' ? article : webArticle
  const feishuWaiting = feishuCapture.status === 'waiting'

  const pick = (key: SourceKey) => {
    if (key === 'image') {
      setActive('image')
      setNotice({ kind: 'info', text: '图文暂不支持一键发布：可导出素材后到平台手动上传' })
      return
    }
    if (key === 'web') {
      setWebArticle(prev => web ?? prev)
      setActive('web')
      if (webArticle) setArticle(webArticle)
      return
    }
    // 切到 AI 文章前，先把当前这篇网页稿记在本地 state，切回来还能还原
    if (active === 'web') setWebArticle(article)
    setActive('ai')
    if (aiDraft) setArticle(aiDraft)
  }

  const handleExtract = async () => {
    setExtracting(true)
    try {
      const ok = await extractFromActiveTab()
      if (ok) {
        const latest = useConsoleStore.getState().article
        if (latest) setWebArticle(latest)
      }
    } finally {
      setExtracting(false)
    }
  }

  const clearAI = async () => {
    await saveAIArticle(null)
    setAiDraft(null)
    if (active === 'ai') {
      setActive('web')
      if (webArticle) setArticle(webArticle)
    }
  }

  const cards = useMemo(
    () => [
      {
        key: 'web' as SourceKey,
        badge: '网页 / 飞书',
        tone: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
        title: web?.title || '',
        meta: web ? `${wordCount(web)} 字${web.imageCount ? ` · ${web.imageCount} 张图` : ''}` : '',
        publishable: true,
      },
      {
        key: 'ai' as SourceKey,
        badge: 'AI 文章',
        tone: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
        title: aiDraft?.title || '',
        meta: aiDraft ? `${wordCount(aiDraft)} 字${aiDraft.imageCount ? ` · ${aiDraft.imageCount} 张图` : ''}` : '',
        publishable: true,
      },
      {
        key: 'image' as SourceKey,
        badge: 'AI 图文',
        tone: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
        title: imgDraft?.title || '',
        meta: imgDraft
          ? `${imgDraft.pages.length} 页 · ${imgDraft.tags.length} 个话题`
          : '',
        publishable: false,
      },
    ],
    [web, aiDraft, imgDraft],
  )

  return (
    <section className="uga-card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium">本次发布</h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            三条来源各自独立，选中哪条就发哪条；也可以先导出到本地，下次再发
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            className="uga-btn-secondary px-2.5 py-1 text-xs"
            onClick={() => startFeishuCapture()}
            disabled={feishuWaiting}
            title="打开飞书云文档，在飞书里编好图文，回到这里就自动带过来"
          >
            <Feather className="h-3.5 w-3.5" /> 飞书提取
          </button>
          <button
            className="uga-btn-secondary px-2.5 py-1 text-xs"
            onClick={() => void handleExtract()}
            disabled={extracting}
          >
            {extracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            当前页面
          </button>
          <Link
            to="/compose"
            className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/10"
          >
            <Sparkles className="h-3.5 w-3.5" />
            去 AI 创作
          </Link>
        </div>
      </div>

      {feishuWaiting && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
          <Loader2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 animate-spin text-primary" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">正在等待飞书文档</p>
            <p className="mt-0.5 leading-relaxed text-muted-foreground">
              在飞书里打开任意文档，正文与图片会自动提取到这里（30 分钟内有效）。
            </p>
          </div>
          <button className="flex-shrink-0 text-muted-foreground hover:text-foreground" onClick={() => cancelFeishuCapture()}>
            取消
          </button>
        </div>
      )}

      <div className="grid gap-2.5 lg:grid-cols-3">
        {cards.map(card => {
          const selected = active === card.key
          const empty = !card.title
          return (
            <div
              key={card.key}
              className={`flex min-w-0 flex-col rounded-lg border p-3 transition-colors ${
                selected ? 'border-primary/55 bg-primary/[0.04] shadow-sm' : 'bg-background'
              }`}
            >
              <div className="mb-2 flex items-center justify-between gap-1">
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${card.tone}`}>
                  {card.badge}
                </span>
                {selected ? (
                  <span className="flex items-center gap-0.5 text-[10px] font-medium text-primary">
                    <CheckCircle2 className="h-3 w-3" /> 已选
                  </span>
                ) : (
                  !empty && (
                    <button className="text-[10px] text-muted-foreground hover:text-foreground" onClick={() => pick(card.key)}>
                      选用
                    </button>
                  )
                )}
              </div>

              <div className="min-h-[46px] flex-1">
                {empty ? (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {card.key === 'web'
                      ? '还没有。从当前页面或飞书文档提取，或在 AI 创作里写完保存。'
                      : card.key === 'ai'
                        ? '还没有。到 AI 创作 → 创作文章里生成一篇。'
                        : '还没有。到 AI 创作 → 创作图文里生成一组。'}
                  </p>
                ) : (
                  <>
                    <p className="line-clamp-2 text-xs font-medium" title={card.title}>
                      {card.title}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-muted-foreground">{card.meta}</p>
                  </>
                )}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1">
                {card.key === 'web' && (
                  <>
                    <button
                      className="uga-btn-ghost px-1.5 py-1 text-[10.5px]"
                      onClick={() => setArticle(null)}
                      disabled={empty}
                      title="清空这一条的原文"
                    >
                      <Trash2 className="h-3 w-3" /> 清空
                    </button>
                    <Link
                      to="/compose"
                      className="uga-btn-ghost px-1.5 py-1 text-[10.5px]"
                    >
                      <PenLine className="h-3 w-3" /> 编辑
                    </Link>
                    {web && (
                      <button
                        className="uga-btn-ghost px-1.5 py-1 text-[10.5px]"
                        onClick={() => downloadArticle(web)}
                        title="导出为 .md，存到本地"
                      >
                        <Download className="h-3 w-3" /> 导出
                      </button>
                    )}
                  </>
                )}
                {card.key === 'ai' && (
                  <>
                    <Link to="/compose" className="uga-btn-ghost px-1.5 py-1 text-[10.5px]">
                      <PenLine className="h-3 w-3" /> 编辑
                    </Link>
                    {aiDraft && (
                      <>
                        <button
                          className="uga-btn-ghost px-1.5 py-1 text-[10.5px]"
                          onClick={() => downloadArticle(aiDraft)}
                          title="导出为 .md，存到本地"
                        >
                          <Download className="h-3 w-3" /> 导出
                        </button>
                        <button
                          className="uga-btn-ghost px-1.5 py-1 text-[10.5px]"
                          onClick={() => void clearAI()}
                          title="清空 AI 文章草稿"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </>
                )}
                {card.key === 'image' && (
                  <>
                    <Link to="/compose" className="uga-btn-ghost px-1.5 py-1 text-[10.5px]">
                      <PenLine className="h-3 w-3" /> 编辑
                    </Link>
                    {imgDraft && (
                      <button
                        className="uga-btn-ghost px-1.5 py-1 text-[10.5px]"
                        onClick={() => downloadImageText(imgDraft)}
                        title="导出 JSON（含文案与图片），存到本地"
                      >
                        <Download className="h-3 w-3" /> 导出
                      </button>
                    )}
                  </>
                )}
                {card.key === 'image' && !empty && (
                  <span className="ml-auto flex items-center gap-0.5 text-[10px] text-muted-foreground">
                    <ImageIcon className="h-2.5 w-2.5" /> 需手动上传
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {active === 'image' && (
        <p className="mt-2 flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-[10.5px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          <FileText className="h-3 w-3 flex-shrink-0" />
          图文不会进入下面这轮自动发布：小红书 / 抖音图文的接口各家不同，这里只做素材导出，避免出现「看着能发、实际发不出去」。
        </p>
      )}

      <p className="mt-2 flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
        <FilePlus2 className="h-3 w-3" />
        三条来源都只存在本机浏览器；导出后可以存档，下次再导入或直接粘回编辑器。
      </p>
    </section>
  )
}
