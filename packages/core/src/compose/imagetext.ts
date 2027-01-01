/**
 * 图文（图片 + 文案）内容模型与 UX 检测
 *
 * 面向小红书 / 小绿书 / 抖音图文这类「一张图一句话」的形态：
 * 封面 + 若干要点页 + 总结页 + 一段正文文案 + 话题标签。
 *
 * 与文章的区别不是排版，而是**读法**：文章是纵向读文字，图文是横向翻图片，
 * 图片上的字必须少到一眼看完。所以这里的检测不放「字数越多越好」，
 * 而是卡上限（每页 ≤ 40 字、标题 ≤ 20 字），超了就是排版事故。
 *
 * v5.3：页面带页型（cover / content / summary）与版式（cover-hero / points / list / summary），
 * 旧草稿缺这些字段时由 normalizeImageTextDraft 统一补齐，旧数据零迁移。
 */
import { extractJSON } from '../ai/client'
import { buildKnowledgePrompt, readUsedRefIds, USED_REFS_OUTPUT_HINT } from '../knowledge/context'
import type { RetrievedContext } from '../knowledge/types'
import {
  IMAGE_TEXT_LAYOUTS,
  IMAGE_TEXT_PAGE_TYPES,
  IMAGE_TEXT_STYLE_PRESETS,
  getImageTextStylePreset,
  resolveStylePresetId,
  type ImageTextLayout,
  type ImageTextPageType,
  type ImageTextStyleTokens,
} from './image-text/presets'
export { layoutCardText, type CardTextLayout } from './card-layout'
export * from './image-pack'
export * from './image-text/presets'

export interface ImageTextPage {
  id: string
  /** v5.3 页型：封面 / 内容 / 总结（旧数据缺省时按位置推断） */
  type?: ImageTextPageType
  /** v5.3 版式：封面主视觉 / 要点卡 / 清单卡 / 总结卡 */
  layout?: ImageTextLayout
  /** 图片上的大标题（结论句） */
  heading: string
  /** v5.3 副标题（封面副题 / 要点补充） */
  subtitle?: string
  /** 图片上的一句解释 */
  body: string
  /** v5.3 清单要点（2~4 条，每条 ≤ 18 字） */
  bullets?: string[]
  /** 该页画面描述，交给生图模型 */
  imagePrompt?: string
  /** 已生成的图片（dataURL） */
  image?: string
  /** 图片生成失败时的原因，界面上要能看到而不是一直转圈 */
  imageError?: string
  /** v4：合成后的文字卡片图（PNG dataURL，用于发布与导出） */
  cardImage?: string
  /** 合成时的输入 hash，未变化不重复合成 */
  cardHash?: string
}

export interface ImageTextDraft {
  title: string
  /** v5.3：标题候选（最多 3 个，第一个通常就是主标题） */
  titles?: string[]
  /** v5.3：副标题 / 封面副题 */
  subtitle?: string
  /** 封面画面描述（第 1 页用） */
  coverPrompt?: string
  /** 正文文案（发布时填在平台正文区） */
  caption: string
  tags: string[]
  pages: ImageTextPage[]
  /** 视觉风格名（兼容旧字段，取 presets 的中文名） */
  style: string
  /** v5.3 风格预设 id（优先于 style） */
  stylePresetId?: string
  updatedAt: number
}

export const IMAGE_TEXT_STYLES = IMAGE_TEXT_STYLE_PRESETS.map(item => item.name)
export type ImageTextStyle = string

export function emptyImageTextDraft(): ImageTextDraft {
  return {
    title: '',
    caption: '',
    tags: [],
    pages: [],
    style: IMAGE_TEXT_STYLES[0],
    stylePresetId: resolveStylePresetId(IMAGE_TEXT_STYLES[0]),
    updatedAt: Date.now(),
  }
}

// ── v5.3 页型 / 版式推断与归一化 ─────────────────────────

function isPageType(value: unknown): value is ImageTextPageType {
  return typeof value === 'string' && (IMAGE_TEXT_PAGE_TYPES as string[]).includes(value)
}

function isLayout(value: unknown): value is ImageTextLayout {
  return typeof value === 'string' && (IMAGE_TEXT_LAYOUTS as string[]).includes(value)
}

/** 按位置与字段推断页型：第 1 页封面、最后一页（≥3 页时）总结、其余内容 */
export function inferPageType(index: number, total: number, explicit?: unknown): ImageTextPageType {
  if (isPageType(explicit)) return explicit
  if (index === 0) return 'cover'
  if (total >= 3 && index === total - 1) return 'summary'
  return 'content'
}

/** 按页型与 bullets 推断版式：封面→cover-hero、总结→summary、内容有 bullets→list，否则 points */
export function inferPageLayout(
  type: ImageTextPageType,
  bullets?: string[],
  explicit?: unknown
): ImageTextLayout {
  if (isLayout(explicit)) {
    // 版式必须与页型自洽：封面只认 cover-hero，总结只认 summary
    if (type === 'cover') return explicit === 'cover-hero' ? explicit : 'cover-hero'
    if (type === 'summary') return explicit === 'summary' ? explicit : 'summary'
    return explicit === 'list' || explicit === 'points' ? explicit : bullets?.length ? 'list' : 'points'
  }
  if (type === 'cover') return 'cover-hero'
  if (type === 'summary') return 'summary'
  return bullets && bullets.length >= 2 ? 'list' : 'points'
}

/** 给单页补全页型与版式（不修改入参） */
export function resolvePageShape(
  page: ImageTextPage,
  index: number,
  total: number
): ImageTextPage & { type: ImageTextPageType; layout: ImageTextLayout } {
  const type = inferPageType(index, total, page.type)
  const bullets = normalizeBullets(page.bullets)
  const layout = inferPageLayout(type, bullets, page.layout)
  return {
    ...page,
    ...(bullets.length ? { bullets } : {}),
    type,
    layout,
  }
}

function normalizeBullets(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const clean = item.replace(/^[-•·*\d.、\s]+/, '').replace(/\s+/g, ' ').trim()
    if (!clean || out.includes(clean)) continue
    out.push(clean.slice(0, 24))
    if (out.length >= 4) break
  }
  return out
}

function normalizeTitles(value: unknown, mainTitle: string): string[] {
  const out: string[] = []
  const push = (raw: unknown) => {
    if (typeof raw !== 'string') return
    const title = raw.trim().replace(/^["'「《]+|["'」》]+$/g, '').trim()
    if (!title || title.length > 30 || out.includes(title)) return
    out.push(title)
  }
  if (Array.isArray(value)) value.forEach(push)
  // 主标题固定排第一（其余候选保序去重，最多 3 个）
  const rest = mainTitle ? out.filter(title => title !== mainTitle) : out
  return (mainTitle ? [mainTitle, ...rest] : rest).slice(0, 3)
}

/** v5.3：兼容旧草稿——补默认页型 / 版式 / 风格预设，清理非法字段（幂等） */
export function normalizeImageTextDraft(draft: ImageTextDraft): ImageTextDraft {
  const rawPages = Array.isArray(draft.pages) ? draft.pages : []
  const pages = rawPages.map((page, index) => resolvePageShape(page, index, rawPages.length))
  const stylePresetId = resolveStylePresetId(draft.stylePresetId || draft.style)
  const preset = getImageTextStylePreset(stylePresetId)
  const title = (draft.title || '').trim()
  const titles = normalizeTitles(draft.titles, title)
  return {
    ...draft,
    title,
    ...(titles.length ? { titles } : {}),
    ...(draft.subtitle?.trim() ? { subtitle: draft.subtitle.trim() } : {}),
    pages,
    style: preset.name,
    stylePresetId,
    updatedAt: draft.updatedAt || Date.now(),
  }
}

// ── 生成提示词与解析 ──────────────────────────────────────

export interface ImageTextInput {
  topic: string
  /** 总页数（含封面与总结），3~9 */
  pages?: number
  style?: string
  /** 目标读者 */
  audience?: string
  knowledge?: RetrievedContext
}

const PAGE_SHAPE_HINT = `【页型与版式（pages 数组必须按这个结构）】
- 第 1 页 type=cover，layout=cover-hero：heading 为主标题（≤ 20 字），body 为副标题一句话（≤ 24 字），可给 2~3 个 bullets 当关键词胶囊（每个 ≤ 8 字）
- 中间页 type=content：
  · 观点页 layout=points：heading 为结论句（≤ 14 字），body 为一句解释（≤ 34 字）
  · 清单页 layout=list：heading 为清单主题（≤ 14 字），必给 bullets 2~4 条（每条 ≤ 18 字），body 可留空或一句总述
- 最后一页 type=summary，layout=summary：heading 为总结结论（≤ 16 字），body 为行动引导（≤ 30 字），可给 2~3 条 bullets
- 页与页之间递进、不要重复观点；总页数 ≥ 4 时至少 1 页 content 使用 list 版式`

export function imageTextPrompt(input: ImageTextInput): string {
  const pages = Math.min(9, Math.max(3, input.pages || 5))
  const preset = getImageTextStylePreset(input.style)
  const audience = input.audience?.trim() || '普通手机用户'

  return `你是小红书 / 绿书的爆款图文策划，请围绕下面这个主题做一组「卡片 + 文案」。

【主题】${input.topic.trim()}
【读者】${audience}
【视觉风格】${preset.name}（${preset.description}）
【总页数】${pages} 页（含封面与总结）

【硬性要求】
1. 标题 ≤ 20 字，具体、有钩子，不用「震惊」「必看」；额外给 3 个不同角度的候选标题写进 titles 数组（每个 ≤ 20 字）。
2. 副标题 subtitle ≤ 18 字。
3. 正文文案 120~400 字，口语化，短句，可以用 1~2 个 emoji；结尾有一句行动引导。
4. 话题 4~8 个，不带 # 号，2~8 字。
5. 每一页都要有 type / layout / heading / body；heading 必须是结论不是标题词。
6. 不要编造具体数据、机构、人名。
${PAGE_SHAPE_HINT}

【输出格式】只输出 JSON，不要解释、不要代码块标记：
{"title":"标题","titles":["候选1","候选2","候选3"],"subtitle":"副标题","caption":"正文文案","tags":["话题1","话题2"],"coverPrompt":"封面画面描述","pages":[{"type":"cover","layout":"cover-hero","heading":"封面主标题","body":"副标题一句话","bullets":["关键词1","关键词2"],"imagePrompt":"画面描述"},{"type":"content","layout":"points","heading":"结论句","body":"一句解释","imagePrompt":"画面描述"},{"type":"summary","layout":"summary","heading":"总结结论","body":"行动引导","imagePrompt":"画面描述"}]${input.knowledge ? ',"usedRefIds":["K1"]' : ''}}${input.knowledge ? `\n\n${buildKnowledgePrompt(input.knowledge)}\n${USED_REFS_OUTPUT_HINT}` : ''}`
}

/** 生成失败或模型没给全时，用规则兜底拼一条画面描述 */
export function fallbackImagePrompt(heading: string, body: string, style: string): string {
  return `${style}风格的社交媒体卡片插画，主题「${heading}」，画面表达「${body}」，简洁构图，柔和自然光，留白充足，无文字，无真人正脸`
}

export interface ImageTextResult {
  title: string
  titles?: string[]
  subtitle?: string
  caption: string
  tags: string[]
  coverPrompt: string
  pages: ImageTextPage[]
  usedRefIds?: string[]
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback
}

function asTags(value: unknown): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[,，、\s]+/)
      : []
  return raw
    .map(item => String(item).replace(/^#+/, '').trim())
    .filter(item => item.length >= 1 && item.length <= 16)
    .slice(0, 10)
}

export function parseImageText(raw: string, style: string): ImageTextResult | null {
  const json = extractJSON<Record<string, unknown>>(raw)
  if (!json) return null

  const pagesRaw = Array.isArray(json.pages) ? json.pages : []
  const parsedPages = pagesRaw
    .map((item, index): ImageTextPage | null => {
      if (!item || typeof item !== 'object') return null
      const record = item as Record<string, unknown>
      const heading = asString(record.heading)
      if (!heading) return null
      const body = asString(record.body)
      const bullets = normalizeBullets(record.bullets)
      const subtitle = asString(record.subtitle)
      return {
        id: `p${index + 1}`,
        ...(isPageType(record.type) ? { type: record.type } : {}),
        ...(isLayout(record.layout) ? { layout: record.layout } : {}),
        heading,
        ...(subtitle ? { subtitle } : {}),
        body,
        ...(bullets.length ? { bullets } : {}),
        imagePrompt: asString(record.imagePrompt) || fallbackImagePrompt(heading, body, style),
      }
    })
    .filter((p): p is ImageTextPage => p !== null)
    .slice(0, 9)

  const pages = parsedPages.map((page, index) => resolvePageShape(page, index, parsedPages.length))

  const title = asString(json.title)
  if (!title || pages.length === 0) return null

  const usedRefIds = readUsedRefIds(json)
  const titles = normalizeTitles(json.titles, title)
  const subtitle = asString(json.subtitle)
  return {
    title,
    ...(titles.length > 1 ? { titles } : {}),
    ...(subtitle ? { subtitle } : {}),
    caption: asString(json.caption),
    tags: asTags(json.tags),
    coverPrompt: asString(json.coverPrompt) || fallbackImagePrompt(title, '', style),
    pages,
    ...(usedRefIds.length ? { usedRefIds } : {}),
  }
}

// ── UX 检测 ─────────────────────────────────────────────

export interface ImageTextCheck {
  id: string
  label: string
  ok: boolean
  detail: string
  level: 'error' | 'warn'
}

export const IMAGE_TEXT_LIMITS = {
  titleMax: 20,
  captionMin: 80,
  captionMax: 1000,
  tagMin: 3,
  tagMax: 10,
  pageMin: 2,
  pageMax: 9,
  headingMax: 14,
  bodyMax: 34,
  bulletsMin: 2,
  bulletsMax: 4,
  bulletMax: 18,
} as const

/**
 * 图文体检
 *
 * 检查项都能在界面上直接指出「哪一页超标」，而不是给一个总分让人猜。
 * error = 平台大概率不收或排版会崩；warn = 影响点击但不致命。
 */
export function checkImageText(draft: ImageTextDraft): ImageTextCheck[] {
  const L = IMAGE_TEXT_LIMITS
  const normalized = normalizeImageTextDraft(draft)
  const pages = normalized.pages
  const title = normalized.title
  const caption = normalized.caption.trim()
  const longHeading = pages.filter(p => p.heading.trim().length > L.headingMax)
  const longBody = pages.filter(p => p.body.trim().length > L.bodyMax)
  const missingImage = pages.filter(p => !p.image)
  const failedImage = pages.filter(p => p.imageError)
  const emptyPage = pages.filter(p => !p.heading.trim())

  const pageLabel = (page: ImageTextPage) => page.id.replace('p', '') || '?'

  // v5.3：bullets 条数与单条长度
  const badBullets = pages.filter(page => {
    const bullets = page.bullets || []
    if (!bullets.length) return false
    if (bullets.length < L.bulletsMin || bullets.length > L.bulletsMax) return true
    return bullets.some(item => item.trim().length > L.bulletMax)
  })

  // v5.3：页与页标题重复（同义重复观点）
  const seenHeadings = new Map<string, number>()
  const duplicates: number[] = []
  pages.forEach((page, index) => {
    const key = page.heading.trim()
    if (!key) return
    const first = seenHeadings.get(key)
    if (first === undefined) seenHeadings.set(key, index + 1)
    else duplicates.push(index + 1)
  })

  // v5.3：封面 / 总结页（总页数 ≥ 3 才要求总结页）
  const hasCover = pages.length > 0 && pages[0].type === 'cover'
  const needsSummary = pages.length >= 3
  const hasSummary = pages.length > 0 && pages[pages.length - 1].type === 'summary'

  return [
    {
      id: 'title',
      label: '标题长度',
      ok: !!title && title.length <= L.titleMax,
      detail: title ? `${title.length} / ${L.titleMax} 字` : '还没有标题',
      level: 'error',
    },
    {
      id: 'caption',
      label: '正文文案',
      ok: caption.length >= L.captionMin && caption.length <= L.captionMax,
      detail: caption
        ? `${caption.length} 字（建议 ${L.captionMin}~${L.captionMax}）`
        : '还没有正文文案',
      level: 'warn',
    },
    {
      id: 'tags',
      label: '话题标签',
      ok: draft.tags.length >= L.tagMin && draft.tags.length <= L.tagMax,
      detail: `${draft.tags.length} 个（建议 ${L.tagMin}~${L.tagMax}）`,
      level: 'warn',
    },
    {
      id: 'pages',
      label: '图片页数',
      ok: pages.length >= L.pageMin && pages.length <= L.pageMax,
      detail: `${pages.length} 页（含封面与总结，建议 ${L.pageMin}~${L.pageMax}）`,
      level: 'warn',
    },
    {
      id: 'heading',
      label: '每页标题字数',
      ok: longHeading.length === 0,
      detail: longHeading.length
        ? `第 ${longHeading.map(pageLabel).join('、')} 页超过 ${L.headingMax} 字`
        : `都在 ${L.headingMax} 字以内`,
      level: 'error',
    },
    {
      id: 'body',
      label: '每页解释字数',
      ok: longBody.length === 0,
      detail: longBody.length
        ? `第 ${longBody.map(pageLabel).join('、')} 页超过 ${L.bodyMax} 字`
        : `都在 ${L.bodyMax} 字以内`,
      level: 'warn',
    },
    {
      id: 'image',
      label: '图片齐不齐',
      ok: missingImage.length === 0 && failedImage.length === 0,
      detail:
        failedImage.length > 0
          ? `${failedImage.length} 页生图失败，可单页重试`
          : missingImage.length > 0
            ? `${missingImage.length} 页还没有图`
            : '全部有图',
      level: 'warn',
    },
    {
      id: 'empty',
      label: '没有空白页',
      ok: emptyPage.length === 0,
      detail: emptyPage.length ? `${emptyPage.length} 页没写标题` : '每页都有内容',
      level: 'error',
    },
    {
      id: 'cta',
      label: '结尾有引导',
      ok: /(评论|收藏|关注|告诉我|你觉得|你更|试试|保存)/.test(caption),
      detail: '结尾加一句「你会怎么选 / 收藏备用」更容易起互动',
      level: 'warn',
    },
    {
      id: 'cover',
      label: '封面页',
      ok: hasCover,
      detail: hasCover ? '第 1 页是封面' : '第 1 页需要是封面（cover）',
      level: 'warn',
    },
    {
      id: 'summary',
      label: '结尾总结页',
      ok: !needsSummary || hasSummary,
      detail: !needsSummary
        ? '页数较少时可省略总结页'
        : hasSummary
          ? '最后一页是总结'
          : '最后一页建议设为总结（summary）收束并给行动引导',
      level: 'warn',
    },
    {
      id: 'bullets',
      label: '清单条数与长度',
      ok: badBullets.length === 0,
      detail: badBullets.length
        ? `第 ${badBullets.map(pageLabel).join('、')} 页清单需 ${L.bulletsMin}~${L.bulletsMax} 条、每条 ≤ ${L.bulletMax} 字`
        : bulletsSummary(pages),
      level: 'warn',
    },
    {
      id: 'repeat',
      label: '观点不重复',
      ok: duplicates.length === 0,
      detail: duplicates.length
        ? `第 ${duplicates.join('、')} 页与前面的标题重复`
        : '每页标题都不重复',
      level: 'warn',
    },
  ]
}

function bulletsSummary(pages: ImageTextPage[]): string {
  const total = pages.reduce((sum, page) => sum + (page.bullets?.length || 0), 0)
  return total > 0 ? `共 ${total} 条清单要点，长度合规` : '没有清单要点'
}

/** 体检得分（0~100）：error 记 12 分，warn 记 6 分 */
export function imageTextScore(checks: ImageTextCheck[]): number {
  const weight = (c: ImageTextCheck) => (c.level === 'error' ? 12 : 6)
  const total = checks.reduce((sum, c) => sum + weight(c), 0)
  const lost = checks.reduce((sum, c) => (c.ok ? sum : sum + weight(c)), 0)
  return total === 0 ? 100 : Math.round(((total - lost) / total) * 100)
}

/** 体检结果里最该优先处理的一条，放在编辑器顶部当行动建议 */
export function topIssue(checks: ImageTextCheck[]): ImageTextCheck | null {
  return checks.find(c => !c.ok && c.level === 'error') || checks.find(c => !c.ok) || null
}

export type { ImageTextPageType, ImageTextLayout, ImageTextStyleTokens }
