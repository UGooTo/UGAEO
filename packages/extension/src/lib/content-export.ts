/**
 * 内容草稿的本地文件导出 / 剪贴板复制
 *
 * 需求是「可以离线下载或保存到本地电脑，以备下次调用再发布」，
 * 另外还要能直接粘到公众号后台 —— 所以走两条路：
 * - 下载：Markdown（人可读、能重新粘回编辑器）/ HTML（独立网页，带样式）
 * - 复制：把 HTML 以 text/html 写进剪贴板，粘进公众号编辑器能保留段落与图片
 *
 * 公众号编辑器不认 class / <style>，只认行内样式，所以这里一律 inline style。
 */
import type { ImageTextDraft } from '@ugaeo/core'
import type { Article } from '../console/lib/types'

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

const P_STYLE = 'margin:0 0 16px;font-size:16px;line-height:1.8;color:#333;letter-spacing:0.4px;'
const H2_STYLE = 'margin:28px 0 12px;font-size:19px;line-height:1.5;font-weight:700;color:#111;'
const H3_STYLE = 'margin:22px 0 10px;font-size:17px;line-height:1.5;font-weight:600;color:#111;'
const IMG_STYLE = 'max-width:100%;height:auto;display:block;margin:0 auto 16px;border-radius:6px;'
const QUOTE_STYLE =
  'margin:0 0 16px;padding:12px 14px;border-left:3px solid #10b981;background:#f6fffb;color:#333;font-size:15px;line-height:1.8;'

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * 极简 Markdown → 行内样式 HTML
 *
 * 只处理标题、段落、图片、引用、列表与强调 —— 这些都是公众号排版的常用元素；
 * 再复杂的语法（表格、脚注）粘进公众号也保不住，不如不做。
 */
export function markdownToRichHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null

  const closeList = () => {
    if (list) {
      out.push(`</${list}>`)
      list = null
    }
  }

  const inline = (text: string) =>
    escapeHtml(text)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code style="background:#f3f4f6;padding:1px 4px;border-radius:3px;">$1</code>')

  for (const raw of lines) {
    const line = raw.trimEnd()

    if (!line.trim()) {
      closeList()
      continue
    }

    const heading = line.match(/^(#{2,4})\s+(.+)$/)
    if (heading) {
      closeList()
      const isH2 = heading[1].length <= 3
      out.push(
        `<${isH2 ? 'h2' : 'h3'} style="${isH2 ? H2_STYLE : H3_STYLE}">${inline(heading[2])}</${isH2 ? 'h2' : 'h3'}>`,
      )
      continue
    }

    const image = line.match(/^!\[([^\]]*)\]\((.+)\)$/)
    if (image) {
      closeList()
      out.push(`<img src="${image[2]}" alt="${escapeHtml(image[1])}" style="${IMG_STYLE}" />`)
      continue
    }

    const quote = line.match(/^>\s?(.*)$/)
    if (quote) {
      closeList()
      out.push(`<blockquote style="${QUOTE_STYLE}">${inline(quote[1])}</blockquote>`)
      continue
    }

    const bullet = line.match(/^[-*]\s+(.+)$/)
    if (bullet) {
      if (list !== 'ul') {
        closeList()
        out.push('<ul style="margin:0 0 16px;padding-left:22px;font-size:16px;line-height:1.8;color:#333;">')
        list = 'ul'
      }
      out.push(`<li style="margin:0 0 6px;">${inline(bullet[1])}</li>`)
      continue
    }

    const ordered = line.match(/^\d+[.)]\s+(.+)$/)
    if (ordered) {
      if (list !== 'ol') {
        closeList()
        out.push('<ol style="margin:0 0 16px;padding-left:22px;font-size:16px;line-height:1.8;color:#333;">')
        list = 'ol'
      }
      out.push(`<li style="margin:0 0 6px;">${inline(ordered[1])}</li>`)
      continue
    }

    closeList()
    out.push(`<p style="${P_STYLE}">${inline(line)}</p>`)
  }

  closeList()
  return out.join('\n')
}

/** 文章正文 → 可直接粘进公众号的 HTML 片段 */
export function articleToRichHtml(article: Article): string {
  const source = article.markdown || article.content || ''
  const body = article.markdown ? markdownToRichHtml(article.markdown) : source
  const head = [
    `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.4;font-weight:700;color:#111;">${escapeHtml(
      article.title || '未命名文章',
    )}</h1>`,
    article.summary ? `<p style="${P_STYLE}color:#666;">${escapeHtml(article.summary)}</p>` : '',
  ]
    .filter(Boolean)
    .join('\n')
  return `${head}\n${body}`
}

/** 图文 → 一张长页：标题、文案、要点页（图 + 结论 + 解释）、话题 */
export function imageTextToRichHtml(draft: ImageTextDraft): string {
  const pages = draft.pages
    .map((page, index) => {
      const img = page.image
        ? `<img src="${page.image}" alt="${escapeHtml(page.heading)}" style="${IMG_STYLE}" />`
        : `<p style="margin:0 0 8px;color:#999;font-size:13px;">（第 ${index + 1} 页图片未生成）</p>`
      const label = index === 0 ? '封面' : `第 ${index + 1} 页`
      return `<section style="margin:0 0 24px;">
<p style="margin:0 0 6px;font-size:12px;color:#999;">${label}</p>
${img}
<p style="margin:0 0 4px;font-size:17px;font-weight:600;color:#111;">${escapeHtml(page.heading)}</p>
<p style="margin:0 0 0;font-size:15px;line-height:1.7;color:#555;">${escapeHtml(page.body)}</p>
</section>`
    })
    .join('\n')

  return `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.4;font-weight:700;color:#111;">${escapeHtml(
    draft.title || '未命名图文',
  )}</h1>
<p style="${P_STYLE}">${escapeHtml(draft.caption).replace(/\n/g, '<br />')}</p>
${pages}
<p style="margin:16px 0 0;font-size:14px;color:#10b981;">${draft.tags.map(t => `#${escapeHtml(t)}`).join('  ')}</p>`
}

export function downloadArticleMarkdown(article: Article) {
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

export function downloadHtml(filename: string, fragment: string) {
  const page = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<title>${escapeHtml(filename)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1" />
</head>
<body style="margin:0;padding:24px 16px;background:#fff;">
<div style="max-width:680px;margin:0 auto;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;">
${fragment}
</div>
</body></html>`
  download(`${safeName(filename, 'content')}.html`, page, 'text/html')
}

export function downloadImageTextMarkdown(draft: ImageTextDraft) {
  const lines = [
    `# ${draft.title || '未命名图文'}`,
    '',
    draft.caption,
    '',
    ...draft.pages.flatMap((page, index) => [
      `## ${index === 0 ? '封面' : `第 ${index + 1} 页`}：${page.heading}`,
      page.body,
      '',
    ]),
    draft.tags.map(t => `#${t}`).join(' '),
  ]
  download(`${safeName(draft.title, 'imagetext')}.md`, lines.join('\n'), 'text/markdown')
}

/**
 * 复制富文本到剪贴板
 *
 * 用 ClipboardItem 同时写 text/html 与 text/plain：粘进公众号是带样式的正文，
 * 粘进记事本就是纯文字。浏览器不支持时返回 false，由调用方提示改用下载。
 */
export async function copyRichHtml(fragment: string, plain: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([fragment], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      }),
    ])
    return true
  } catch {
    return false
  }
}
