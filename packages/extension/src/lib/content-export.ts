/**
 * 内容草稿的本地文件导出
 *
 * 需求是「可以离线下载或保存到本地电脑，以备下次调用再发布」，
 * 所以导出的是**可读、可再导入**的纯文本：文章给 .md（人可以直接看、也能重新粘回来），
 * 图文给 .json（图是 dataURL，markdown 装不下）。
 */
import type { Article } from '../console/lib/types'
import type { ImageTextDraft } from '@ugaeo/core'

function download(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  // 立刻 revoke 会让部分 Chromium 版本取消下载，延迟释放
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}

/** 文件名里不能出现的字符统一换成下划线 */
function safeName(input: string, fallback: string): string {
  const name = input.trim().replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)
  return name || fallback
}

export function downloadArticle(article: Article) {
  const body = article.markdown || article.content || article.html || ''
  const head = [
    `# ${article.title || '未命名文章'}`,
    article.summary ? `\n> ${article.summary}\n` : '',
    article.tags?.length ? `\n标签：${article.tags.join('、')}\n` : '',
  ]
    .filter(Boolean)
    .join('\n')
  download(`${safeName(article.title, 'article')}.md`, `${head}\n${body}`, 'text/markdown')
}

export function downloadImageText(draft: ImageTextDraft) {
  const payload = {
    kind: 'ugaeo-imagetext',
    version: 1,
    exportedAt: new Date().toISOString(),
    title: draft.title,
    caption: draft.caption,
    tags: draft.tags,
    style: draft.style,
    pages: draft.pages.map((page, index) => ({
      index,
      heading: page.heading,
      body: page.body,
      imagePrompt: page.imagePrompt,
      image: page.image,
    })),
  }
  download(
    `${safeName(draft.title, 'imagetext')}.json`,
    JSON.stringify(payload, null, 2),
    'application/json',
  )
}
