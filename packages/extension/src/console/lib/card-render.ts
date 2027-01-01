/**
 * 图文卡片合成（Canvas 1080×1440，3:4）
 *
 * v5.3：按页型 / 版式分派 4 种版式（cover-hero / points / list / summary），
 * 使用 core 的 6 套风格预设 tokens；背景优先用 AI 插画（cover 裁剪 + 遮罩），
 * 没有插画时用「纯色 / 渐变 + 装饰」的确定性文字卡片，不依赖生图模型。
 */
import {
  getImageTextStylePreset,
  hashText,
  normalizeImageTextDraft,
  resolvePageShape,
  type ImageTextDraft,
  type ImageTextLayout,
  type ImageTextPage,
  type ImageTextStyleTokens,
} from '@ugaeo/core'

export const CARD_WIDTH = 1080
export const CARD_HEIGHT = 1440

const PAD = 88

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

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function headingFont(preset: ImageTextStyleTokens, size: number, weight = 700): string {
  return `${weight} ${size}px ${preset.headingFont}`
}

function bodyFont(preset: ImageTextStyleTokens, size: number, weight = 400): string {
  return `${weight} ${size}px ${preset.bodyFont}`
}

function setFont(ctx: CanvasRenderingContext2D, font: string): void {
  ctx.font = font
}

/** 按像素宽度精确折行（中英混排按字符测宽），超出最大行数时末尾加省略号 */
function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): { lines: string[]; truncated: boolean } {
  const clean = (text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return { lines: [], truncated: false }
  const chars = Array.from(clean)
  const lines: string[] = []
  let line = ''
  let truncated = false

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i]
    const candidate = line + ch
    if (ctx.measureText(candidate).width <= maxWidth || !line) {
      line = candidate
      continue
    }
    if (lines.length + 1 >= maxLines) {
      truncated = true
      break
    }
    lines.push(line.trim())
    line = ch === ' ' ? '' : ch
  }

  if (truncated) {
    const trimmed = Array.from(line.trim())
    let textLine = trimmed.join('')
    while (textLine && ctx.measureText(`${textLine}…`).width > maxWidth) {
      trimmed.pop()
      textLine = trimmed.join('')
    }
    lines.push(`${textLine}…`)
  } else if (line.trim()) {
    lines.push(line.trim())
  }
  return { lines: lines.slice(0, maxLines), truncated }
}

/** 自动缩字号：从 start 降到 min，直到行数不超限或到下限 */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontOf: (size: number) => string,
  maxWidth: number,
  maxLines: number,
  startSize: number,
  minSize: number,
  step = 4
): { lines: string[]; size: number; truncated: boolean } {
  let size = startSize
  setFont(ctx, fontOf(size))
  let result = wrapLines(ctx, text, maxWidth, maxLines)
  while (result.truncated && size > minSize) {
    size -= step
    setFont(ctx, fontOf(size))
    result = wrapLines(ctx, text, maxWidth, maxLines)
  }
  return { ...result, size }
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  preset: ImageTextStyleTokens,
  img: HTMLImageElement | null
): boolean {
  if (img) {
    drawCover(ctx, img)
    const gradient = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT)
    if (preset.dark) {
      gradient.addColorStop(0, 'rgba(6, 14, 26, 0.42)')
      gradient.addColorStop(0.55, 'rgba(6, 14, 26, 0.62)')
      gradient.addColorStop(1, 'rgba(6, 14, 26, 0.86)')
    } else {
      gradient.addColorStop(0, 'rgba(248, 251, 255, 0.72)')
      gradient.addColorStop(0.5, 'rgba(248, 251, 255, 0.82)')
      gradient.addColorStop(1, 'rgba(248, 251, 255, 0.94)')
    }
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)
    return true
  }

  if (preset.background.type === 'gradient') {
    const angle = ((preset.background.angle ?? 135) * Math.PI) / 180
    const x2 = CARD_WIDTH * Math.cos(angle)
    const y2 = CARD_HEIGHT * Math.sin(angle)
    const gradient = ctx.createLinearGradient(0, 0, Math.abs(x2) || CARD_WIDTH, Math.abs(y2) || CARD_HEIGHT)
    gradient.addColorStop(0, preset.background.from)
    gradient.addColorStop(1, preset.background.to)
    ctx.fillStyle = gradient
  } else {
    const gradient = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT)
    gradient.addColorStop(0, preset.background.from)
    gradient.addColorStop(1, preset.background.to)
    ctx.fillStyle = gradient
  }
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)
  return false
}

function drawDecor(ctx: CanvasRenderingContext2D, preset: ImageTextStyleTokens): void {
  ctx.save()
  ctx.strokeStyle = preset.decorColor
  ctx.fillStyle = preset.decorColor
  if (preset.decor === 'rings') {
    ctx.lineWidth = 3
    for (const [cx, cy, r] of [
      [CARD_WIDTH - 110, 180, 220],
      [CARD_WIDTH - 110, 180, 320],
      [120, CARD_HEIGHT - 120, 180],
    ] as const) {
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.stroke()
    }
  } else if (preset.decor === 'grid') {
    ctx.lineWidth = 2
    for (let x = 60; x <= CARD_WIDTH - 60; x += 120) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, CARD_HEIGHT)
      ctx.stroke()
    }
    for (let y = 60; y <= CARD_HEIGHT - 60; y += 120) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(CARD_WIDTH, y)
      ctx.stroke()
    }
  } else if (preset.decor === 'dots') {
    for (let x = 48; x <= CARD_WIDTH - 48; x += 96) {
      for (let y = 48; y <= CARD_HEIGHT - 48; y += 96) {
        ctx.beginPath()
        ctx.arc(x, y, 4, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  } else if (preset.decor === 'blob') {
    ctx.beginPath()
    ctx.ellipse(CARD_WIDTH - 60, 240, 320, 260, -0.4, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  preset: ImageTextStyleTokens,
  text: string,
  x: number,
  y: number,
  opts: { size?: number; solid?: boolean } = {}
): number {
  const size = opts.size ?? 34
  setFont(ctx, headingFont(preset, size, 600))
  const paddingX = 26
  const width = Math.min(CARD_WIDTH - PAD * 2, ctx.measureText(text).width + paddingX * 2)
  const height = size + 26
  roundRect(ctx, x, y, width, height, height / 2)
  ctx.fillStyle = opts.solid ? preset.accent : preset.badgeBg
  ctx.fill()
  ctx.fillStyle = opts.solid ? preset.markerText : preset.badgeText
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillText(text, x + paddingX, y + height / 2 + 1)
  ctx.textBaseline = 'top'
  return width
}

function drawChips(
  ctx: CanvasRenderingContext2D,
  preset: ImageTextStyleTokens,
  items: string[],
  x: number,
  y: number,
  maxWidth: number,
  size = 38
): number {
  if (!items.length) return y
  let cursorX = x
  let cursorY = y
  const height = size + 30
  setFont(ctx, bodyFont(preset, size, 500))
  for (const raw of items.slice(0, 4)) {
    const text = raw.length > 14 ? `${raw.slice(0, 13)}…` : raw
    const width = Math.min(maxWidth, ctx.measureText(text).width + 44)
    if (cursorX + width > x + maxWidth) {
      cursorX = x
      cursorY += height + 18
    }
    roundRect(ctx, cursorX, cursorY, width, height, 18)
    ctx.fillStyle = preset.accentSoft
    ctx.fill()
    ctx.fillStyle = preset.badgeText
    ctx.textBaseline = 'middle'
    ctx.fillText(text, cursorX + 22, cursorY + height / 2 + 1)
    ctx.textBaseline = 'top'
    cursorX += width + 18
  }
  return cursorY + height
}

function drawDots(
  ctx: CanvasRenderingContext2D,
  preset: ImageTextStyleTokens,
  index: number,
  total: number,
  rightX: number,
  centerY: number
): void {
  const count = Math.min(total, 9)
  const activeIndex = Math.min(index, count - 1)
  const dotSize = 14
  const gap = 16
  let x = rightX - (count * dotSize + (count - 1) * gap)
  for (let i = 0; i < count; i += 1) {
    ctx.beginPath()
    if (i === activeIndex) {
      roundRect(ctx, x - 4, centerY - dotSize / 2 - 4, dotSize * 2 + 8, dotSize + 8, (dotSize + 8) / 2)
      ctx.fillStyle = preset.accent
      ctx.fill()
      x += dotSize * 2 + 8 + gap
      continue
    }
    ctx.arc(x + dotSize / 2, centerY, dotSize / 2, 0, Math.PI * 2)
    ctx.fillStyle = preset.decorColor
    ctx.fill()
    x += dotSize + gap
  }
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  preset: ImageTextStyleTokens,
  brandName: string,
  index: number,
  total: number
): void {
  const y = CARD_HEIGHT - 122
  setFont(ctx, bodyFont(preset, 34, 500))
  ctx.fillStyle = preset.muted
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const brand = (brandName || 'UG·AEO').slice(0, 18)
  ctx.fillText(brand, PAD, y)
  drawDots(ctx, preset, index, total, CARD_WIDTH - PAD, y)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
}

function drawParagraph(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  size: number,
  lineHeightRatio = 1.42
): number {
  let cursor = y
  for (const line of lines) {
    ctx.fillText(line, x, cursor)
    cursor += size * lineHeightRatio
  }
  return cursor
}

// ── 4 种版式 ─────────────────────────────────────────────

function drawCoverHero(
  ctx: CanvasRenderingContext2D,
  preset: ImageTextStyleTokens,
  page: ImageTextPage,
  opts: { brandName: string; index: number; total: number; hasPhoto: boolean }
): void {
  const maxWidth = CARD_WIDTH - PAD * 2
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'

  // 顶部：胶囊标签 + 品牌
  const hasPhoto = opts.hasPhoto
  const labelBg = hasPhoto ? 'rgba(255,255,255,0.9)' : preset.badgeBg
  roundRect(ctx, PAD, 96, 168, 62, 31)
  ctx.fillStyle = labelBg
  ctx.fill()
  setFont(ctx, headingFont(preset, 32, 600))
  ctx.fillStyle = preset.badgeText
  ctx.textBaseline = 'middle'
  ctx.fillText('封面', PAD + 42, 128)
  ctx.textBaseline = 'top'

  // 装饰条
  roundRect(ctx, PAD, 320, 110, 12, 6)
  ctx.fillStyle = preset.accent
  ctx.fill()

  // 主标题
  const title = fitText(ctx, page.heading, size => headingFont(preset, size, 700), maxWidth, 3, 112, 68, 6)
  ctx.fillStyle = preset.title
  let y = drawParagraph(ctx, title.lines, PAD, 380, title.size, 1.18)

  // 副标题（没有 subtitle 用 body）
  const subtitle = (page.subtitle || page.body || '').trim()
  if (subtitle) {
    y += 26
    setFont(ctx, bodyFont(preset, 52, 500))
    const sub = wrapLines(ctx, subtitle, maxWidth, 2)
    ctx.fillStyle = preset.body
    y = drawParagraph(ctx, sub.lines, PAD, y, 52, 1.42)
  }

  // 关键词胶囊
  if (page.bullets?.length) {
    drawChips(ctx, preset, page.bullets, PAD, y + 44, maxWidth, 40)
  }

  drawFooter(ctx, preset, opts.brandName, opts.index, opts.total)
}

function drawPoints(
  ctx: CanvasRenderingContext2D,
  preset: ImageTextStyleTokens,
  page: ImageTextPage,
  opts: { brandName: string; index: number; total: number; hasPhoto: boolean }
): void {
  const maxWidth = CARD_WIDTH - PAD * 2
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'

  // 序号水印
  const num = String(opts.index).padStart(2, '0')
  setFont(ctx, headingFont(preset, 132, 700))
  ctx.fillStyle = preset.accent
  ctx.globalAlpha = 0.22
  ctx.fillText(num, PAD - 6, 78)
  ctx.globalAlpha = 1

  // 右上角徽标
  const badgeText = `要点 ${num}`
  setFont(ctx, headingFont(preset, 32, 600))
  const badgeWidth = ctx.measureText(badgeText).width + 52
  roundRect(ctx, CARD_WIDTH - PAD - badgeWidth, 100, badgeWidth, 58, 29)
  ctx.fillStyle = preset.badgeBg
  ctx.fill()
  setFont(ctx, headingFont(preset, 32, 600))
  ctx.fillStyle = preset.badgeText
  ctx.textBaseline = 'middle'
  ctx.fillText(badgeText, CARD_WIDTH - PAD - badgeWidth + 26, 130)
  ctx.textBaseline = 'top'

  // 强调短条
  roundRect(ctx, PAD, 300, 96, 12, 6)
  ctx.fillStyle = preset.accent
  ctx.fill()

  // 结论
  const heading = fitText(ctx, page.heading, size => headingFont(preset, size, 700), maxWidth, 3, 92, 62, 6)
  ctx.fillStyle = preset.title
  let y = drawParagraph(ctx, heading.lines, PAD, 352, heading.size, 1.2)

  // 解释
  if (page.body?.trim()) {
    y += 34
    setFont(ctx, bodyFont(preset, 54, 400))
    const body = wrapLines(ctx, page.body, maxWidth, 4)
    ctx.fillStyle = preset.body
    y = drawParagraph(ctx, body.lines, PAD, y, 54, 1.46)
  }

  // 补充清单
  if (page.bullets?.length) {
    y += 40
    setFont(ctx, bodyFont(preset, 44, 500))
    for (const item of page.bullets.slice(0, 4)) {
      ctx.beginPath()
      ctx.arc(PAD + 14, y + 28, 9, 0, Math.PI * 2)
      ctx.fillStyle = preset.accent
      ctx.fill()
      const line = wrapLines(ctx, item, maxWidth - 54, 1).lines[0] || item
      ctx.fillStyle = preset.body
      ctx.fillText(line, PAD + 48, y)
      y += 76
    }
  }

  drawFooter(ctx, preset, opts.brandName, opts.index, opts.total)
}

function drawList(
  ctx: CanvasRenderingContext2D,
  preset: ImageTextStyleTokens,
  page: ImageTextPage,
  opts: { brandName: string; index: number; total: number; hasPhoto: boolean }
): void {
  const maxWidth = CARD_WIDTH - PAD * 2
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'

  // 顶部徽标
  const badgeWidth = drawBadge(ctx, preset, '清单', PAD, 96, { size: 32 })
  void badgeWidth

  // 标题
  const heading = fitText(ctx, page.heading, size => headingFont(preset, size, 700), maxWidth, 2, 82, 58, 6)
  ctx.fillStyle = preset.title
  let y = drawParagraph(ctx, heading.lines, PAD, 220, heading.size, 1.2)

  if (page.subtitle || page.body) {
    y += 14
    setFont(ctx, bodyFont(preset, 44, 400))
    const intro = wrapLines(ctx, page.subtitle || page.body, maxWidth, 2)
    ctx.fillStyle = preset.muted
    y = drawParagraph(ctx, intro.lines, PAD, y, 44, 1.4)
  }

  y = Math.max(y + 48, 520)
  const items = page.bullets?.length ? page.bullets.slice(0, 4) : ['把这一页换成你的第一条要点']
  const rowHeight = Math.min(150, Math.floor((CARD_HEIGHT - 230 - y) / Math.max(items.length, 1)))

  items.forEach((item, idx) => {
    const rowY = y + idx * rowHeight
    // 勾选圆
    ctx.beginPath()
    ctx.arc(PAD + 32, rowY + 36, 32, 0, Math.PI * 2)
    ctx.fillStyle = preset.accentSoft
    ctx.fill()
    setFont(ctx, headingFont(preset, 34, 700))
    ctx.fillStyle = preset.accent
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(idx + 1), PAD + 32, rowY + 38)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'

    // 条目文字
    const itemSize = rowHeight < 130 ? 40 : 46
    const fitted = fitText(ctx, item, size => bodyFont(preset, size, 500), maxWidth - 100, 2, itemSize, 32, 4)
    setFont(ctx, bodyFont(preset, fitted.size, 500))
    ctx.fillStyle = preset.title
    drawParagraph(ctx, fitted.lines, PAD + 92, rowY + (rowHeight < 130 ? 12 : 8), fitted.size, 1.3)

    if (idx < items.length - 1) {
      ctx.strokeStyle = preset.decorColor
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(PAD + 92, rowY + rowHeight - 16)
      ctx.lineTo(CARD_WIDTH - PAD, rowY + rowHeight - 16)
      ctx.stroke()
    }
  })

  drawFooter(ctx, preset, opts.brandName, opts.index, opts.total)
}

function drawSummary(
  ctx: CanvasRenderingContext2D,
  preset: ImageTextStyleTokens,
  page: ImageTextPage,
  opts: { brandName: string; index: number; total: number; hasPhoto: boolean }
): void {
  const maxWidth = CARD_WIDTH - PAD * 2
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'

  // 顶部胶囊
  drawBadge(ctx, preset, '总结', PAD, 96, { size: 32, solid: true })

  // 强调引号
  setFont(ctx, headingFont(preset, 180, 700))
  ctx.fillStyle = preset.accent
  ctx.globalAlpha = 0.22
  ctx.fillText('“', PAD - 12, 180)
  ctx.globalAlpha = 1

  // 结论
  const heading = fitText(ctx, page.heading, size => headingFont(preset, size, 700), maxWidth, 3, 100, 64, 6)
  ctx.fillStyle = preset.title
  let y = drawParagraph(ctx, heading.lines, PAD, 350, heading.size, 1.2)

  // 行动引导
  if (page.body?.trim()) {
    y += 32
    setFont(ctx, bodyFont(preset, 54, 400))
    const body = wrapLines(ctx, page.body, maxWidth, 3)
    ctx.fillStyle = preset.body
    y = drawParagraph(ctx, body.lines, PAD, y, 54, 1.46)
  }

  if (page.bullets?.length) {
    drawChips(ctx, preset, page.bullets, PAD, y + 46, maxWidth, 40)
  }

  // 底部行动条
  const barY = CARD_HEIGHT - 250
  roundRect(ctx, PAD, barY, CARD_WIDTH - PAD * 2, 86, 22)
  ctx.fillStyle = preset.accentSoft
  ctx.fill()
  setFont(ctx, headingFont(preset, 36, 600))
  ctx.fillStyle = preset.badgeText
  ctx.textBaseline = 'middle'
  ctx.fillText('收藏这一组，下次直接照着做', PAD + 34, barY + 45)
  ctx.textBaseline = 'top'

  drawFooter(ctx, preset, opts.brandName, opts.index, opts.total)
}

export function cardInputHash(page: ImageTextPage, style: string, brandName: string): string {
  const preset = getImageTextStylePreset(style)
  return hashText(
    [
      preset.id,
      brandName,
      page.type || '',
      page.layout || '',
      page.heading,
      page.subtitle || '',
      page.body,
      (page.bullets || []).join('|'),
      (page.image || '').length,
      (page.image || '').slice(0, 160),
    ].join('|')
  )
}

/**
 * 列出还需要重绘的页面 id：没有卡片图，或 hash 与当前内容 / 版式 / 风格 / 品牌不一致。
 * 用于工作台的「待重绘」增量提示（改字只影响改动过的那几页）。
 */
export function listStalePageIds(draft: ImageTextDraft, brandName = ''): string[] {
  const normalized = normalizeImageTextDraft(draft)
  const preset = getImageTextStylePreset(normalized.stylePresetId || normalized.style)
  return normalized.pages
    .filter(page => {
      const hash = cardInputHash(page, preset.id, brandName)
      return !page.cardImage || page.cardHash !== hash
    })
    .map(page => page.id)
}

/** 按页顺序收集已合成卡片图（导出图片包与发布用，保证 01.png… 页序与预览一致） */
export function collectCardImages(draft: ImageTextDraft): string[] {
  return normalizeImageTextDraft(draft).pages
    .map(page => page.cardImage || page.image)
    .filter((src): src is string => !!src && src.startsWith('data:'))
}

export async function renderCardImage(
  page: ImageTextPage,
  opts: { style: string; brandName?: string; index: number; total: number; presetId?: string }
): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_WIDTH
  canvas.height = CARD_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''

  const shaped = resolvePageShape(page, opts.index, opts.total)
  const layout: ImageTextLayout = shaped.layout
  const preset = getImageTextStylePreset(opts.presetId || opts.style)

  const bg = page.image ? await loadImage(page.image) : null
  const hasPhoto = drawBackground(ctx, preset, bg)
  if (!hasPhoto) drawDecor(ctx, preset)

  // 带插画时所有版式统一改走深色/浅色遮罩后的配色，保证可读性
  const palette: ImageTextStyleTokens = hasPhoto
    ? {
        ...preset,
        title: preset.dark ? '#ffffff' : '#0b2545',
        body: preset.dark ? '#e2ecf8' : '#2c4257',
        muted: preset.dark ? '#b9cde4' : '#4d6478',
        badgeBg: 'rgba(255,255,255,0.86)',
        badgeText: '#0b5fa8',
        accentSoft: 'rgba(255,255,255,0.72)',
        decorColor: 'rgba(255,255,255,0.22)',
      }
    : preset

  const shared = {
    brandName: opts.brandName || '',
    index: opts.index,
    total: opts.total,
    hasPhoto,
  }

  if (layout === 'cover-hero') drawCoverHero(ctx, palette, shaped, shared)
  else if (layout === 'list') drawList(ctx, palette, shaped, shared)
  else if (layout === 'summary') drawSummary(ctx, palette, shaped, shared)
  else drawPoints(ctx, palette, shaped, shared)

  return canvas.toDataURL('image/png')
}

/** 为所有缺少/过期卡片图的页面合成 PNG（返回新草稿，不直接落库） */
export async function renderImageTextCards(
  draft: ImageTextDraft,
  brandName = ''
): Promise<{ draft: ImageTextDraft; rendered: number; failed: number }> {
  const normalized = normalizeImageTextDraft(draft)
  const preset = getImageTextStylePreset(normalized.stylePresetId || normalized.style)
  let rendered = 0
  let failed = 0
  const pages: ImageTextPage[] = []

  for (let i = 0; i < normalized.pages.length; i += 1) {
    const page = normalized.pages[i]
    const hash = cardInputHash(page, preset.id, brandName)
    if (page.cardImage && page.cardHash === hash) {
      pages.push(page)
      continue
    }
    try {
      const cardImage = await renderCardImage(page, {
        style: preset.name,
        presetId: preset.id,
        brandName,
        index: i,
        total: normalized.pages.length,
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

  return { draft: { ...normalized, pages, updatedAt: Date.now() }, rendered, failed }
}
