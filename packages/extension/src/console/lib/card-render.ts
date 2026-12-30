/**
 * 图文卡片合成（Canvas 1080×1440，3:4）
 * 背景优先使用 AI 插画（cover 裁剪），叠加渐变遮罩与文字；输出 PNG dataURL。
 */
import { hashText, layoutCardText, type ImageTextDraft, type ImageTextPage } from '@ugaeo/core'

export const CARD_WIDTH = 1080
export const CARD_HEIGHT = 1440

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    if (!src) return resolve(null)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement): void {
  const scale = Math.max(CARD_WIDTH / img.width, CARD_HEIGHT / img.height)
  const w = img.width * scale
  const h = img.height * scale
  ctx.drawImage(img, (CARD_WIDTH - w) / 2, (CARD_HEIGHT - h) / 2, w, h)
}

export function cardInputHash(page: ImageTextPage, style: string, brandName: string): string {
  return hashText(`${style}|${brandName}|${page.heading}|${page.body}|${(page.image || '').length}|${(page.image || '').slice(0, 160)}`)
}

export async function renderCardImage(
  page: ImageTextPage,
  opts: { style: string; brandName?: string; index: number; total: number }
): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_WIDTH
  canvas.height = CARD_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''

  const darkStyle = opts.style === '深色杂志'
  ctx.fillStyle = darkStyle ? '#111318' : '#f6f4ef'
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)

  const bg = page.image ? await loadImage(page.image) : null
  if (bg) {
    drawCover(ctx, bg)
    const gradient = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT)
    gradient.addColorStop(0, 'rgba(0,0,0,0.18)')
    gradient.addColorStop(0.55, 'rgba(0,0,0,0.42)')
    gradient.addColorStop(1, 'rgba(0,0,0,0.72)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)
  }

  const textColor = bg || darkStyle ? '#ffffff' : '#1f2937'
  const subColor = bg || darkStyle ? 'rgba(255,255,255,0.88)' : '#4b5563'
  const accent = '#10b981'
  const pad = 96
  const maxWidth = CARD_WIDTH - pad * 2

  ctx.textBaseline = 'top'
  ctx.fillStyle = accent
  ctx.fillRect(pad, 120, 96, 10)

  // 标题（最多 2 行，粗体自适应）
  const headingLayout = layoutCardText(page.heading, 11, 2)
  let headingSize = 104
  ctx.font = `700 ${headingSize}px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`
  while (headingSize > 64 && headingLayout.lines.some(l => ctx.measureText(l).width > maxWidth)) {
    headingSize -= 6
    ctx.font = `700 ${headingSize}px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`
  }
  ctx.fillStyle = textColor
  let y = 520
  for (const line of headingLayout.lines) {
    ctx.fillText(line, pad, y)
    y += headingSize * 1.22
  }

  // 解释（最多 3 行）
  const bodyLayout = layoutCardText(page.body, 15, 3)
  ctx.font = `400 58px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`
  ctx.fillStyle = subColor
  y += 26
  for (const line of bodyLayout.lines) {
    ctx.fillText(line, pad, y)
    y += 78
  }

  // 页脚：品牌 + 页码
  ctx.font = `500 38px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`
  ctx.fillStyle = subColor
  if (opts.brandName) ctx.fillText(opts.brandName.slice(0, 20), pad, CARD_HEIGHT - 150)
  const pageText = `${opts.index + 1} / ${opts.total}`
  ctx.textAlign = 'right'
  ctx.fillText(pageText, CARD_WIDTH - pad, CARD_HEIGHT - 150)
  ctx.textAlign = 'left'

  return canvas.toDataURL('image/png')
}

/** 为所有缺少/过期卡片图的页面合成 PNG（返回新草稿，不直接落库） */
export async function renderImageTextCards(
  draft: ImageTextDraft,
  brandName = ''
): Promise<{ draft: ImageTextDraft; rendered: number; failed: number }> {
  let rendered = 0
  let failed = 0
  const pages: ImageTextPage[] = []
  for (let i = 0; i < (draft.pages || []).length; i++) {
    const page = draft.pages[i]
    const hash = cardInputHash(page, draft.style || '清爽白底', brandName)
    if (page.cardImage && page.cardHash === hash) {
      pages.push(page)
      continue
    }
    try {
      const cardImage = await renderCardImage(page, {
        style: draft.style || '清爽白底',
        brandName,
        index: i,
        total: draft.pages.length,
      })
      if (cardImage) {
        pages.push({ ...page, cardImage, cardHash: hash })
        rendered += 1
      } else {
        pages.push(page)
        failed += 1
      }
    } catch {
      pages.push(page)
      failed += 1
    }
  }
  return { draft: { ...draft, pages, updatedAt: Date.now() }, rendered, failed }
}
