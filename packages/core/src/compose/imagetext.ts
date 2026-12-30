/**
 * 图文（图片 + 文案）内容模型与 UX 检测
 *
 * 面向小红书 / 小绿书 / 抖音图文这类「一张图一句话」的形态：
 * 封面 + 若干要点页 + 一段正文文案 + 话题标签。
 *
 * 与文章的区别不是排版，而是**读法**：文章是纵向读文字，图文是横向翻图片，
 * 图片上的字必须少到一眼看完。所以这里的检测不放「字数越多越好」，
 * 而是卡上限（每页 ≤ 40 字、标题 ≤ 20 字），超了就是排版事故。
 */
import { extractJSON } from '../ai/client'
import { buildKnowledgePrompt, readUsedRefIds, USED_REFS_OUTPUT_HINT } from '../knowledge/context'
import type { RetrievedContext } from '../knowledge/types'
export { layoutCardText, type CardTextLayout } from './card-layout'
export * from './image-pack'

export interface ImageTextPage {
  id: string
  /** 图片上的大标题（结论句） */
  heading: string
  /** 图片上的一句解释 */
  body: string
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
  /** 封面画面描述（第 1 页用） */
  coverPrompt?: string
  /** 正文文案（发布时填在平台正文区） */
  caption: string
  tags: string[]
  pages: ImageTextPage[]
  /** 视觉风格，生图时拼进提示词 */
  style: string
  updatedAt: number
}

export const IMAGE_TEXT_STYLES = ['清爽白底', '暖色手账', '深色杂志', '简约图表'] as const
export type ImageTextStyle = (typeof IMAGE_TEXT_STYLES)[number]

export function emptyImageTextDraft(): ImageTextDraft {
  return {
    title: '',
    caption: '',
    tags: [],
    pages: [],
    style: IMAGE_TEXT_STYLES[0],
    updatedAt: Date.now(),
  }
}

export interface ImageTextInput {
  topic: string
  /** 要点页数量（不含封面），3~8 */
  pages?: number
  style?: string
  /** 目标读者 */
  audience?: string
  knowledge?: RetrievedContext
}

export function imageTextPrompt(input: ImageTextInput): string {
  const pages = Math.min(8, Math.max(3, input.pages || 5))
  const style = input.style || IMAGE_TEXT_STYLES[0]
  const audience = input.audience?.trim() || '普通手机用户'

  return `你是小红书 / 小绿书的爆款图文策划，请围绕下面这个主题做一组「要点卡片 + 文案」。

【主题】${input.topic.trim()}
【读者】${audience}
【视觉风格】${style}
【要点页数量】${pages} 页（不含封面）

【硬性要求】
1. 标题 ≤ 20 字，具体、有钩子，不用「震惊」「必看」。
2. 正文文案 120~400 字，口语化，短句，可以用 1~2 个 emoji；结尾有一句行动引导。
3. 话题 4~8 个，不带 # 号，2~8 字。
4. 每一页是「一句结论 + 一句解释」：
   - heading ≤ 14 字，必须是结论（不是标题词）；
   - body ≤ 34 字，说清为什么 / 怎么做；
   - 同一组里不要重复观点，页与页之间要有递进。
5. 每页给一个 imagePrompt（中文 40~70 字）：画面主体、构图、光线、配色，
   不要出现文字排版、不要真人正脸、不要品牌 Logo。
6. 禁止编造具体数据、机构、人名。

【输出格式】只输出 JSON，不要解释、不要代码块标记：
{"title":"标题","caption":"正文文案","tags":["话题1","话题2"],"coverPrompt":"封面画面描述","pages":[{"heading":"结论句","body":"一句解释","imagePrompt":"画面描述"}]${input.knowledge ? ',"usedRefIds":["K1"]' : ''}}${input.knowledge ? `\n\n${buildKnowledgePrompt(input.knowledge)}\n${USED_REFS_OUTPUT_HINT}` : ''}`
}

/** 生成失败或模型没给全时，用规则兜底拼一条画面描述 */
export function fallbackImagePrompt(heading: string, body: string, style: string): string {
  return `${style}风格的社交媒体卡片插画，主题「${heading}」，画面表达「${body}」，简洁构图，柔和自然光，留白充足，无文字，无真人正脸`
}

export interface ImageTextResult {
  title: string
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
  const pages = pagesRaw
    .map((item, index): ImageTextPage | null => {
      if (!item || typeof item !== 'object') return null
      const record = item as Record<string, unknown>
      const heading = asString(record.heading)
      if (!heading) return null
      const body = asString(record.body)
      return {
        id: `p${index + 1}`,
        heading,
        body,
        imagePrompt: asString(record.imagePrompt) || fallbackImagePrompt(heading, body, style),
      }
    })
    .filter((p): p is ImageTextPage => p !== null)
    .slice(0, 8)

  const title = asString(json.title)
  if (!title || pages.length === 0) return null

  const usedRefIds = readUsedRefIds(json)
  return {
    title,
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
} as const

/**
 * 图文体检
 *
 * 检查项都能在界面上直接指出「哪一页超标」，而不是给一个总分让人猜。
 * error = 平台大概率不收或排版会崩；warn = 影响点击但不致命。
 */
export function checkImageText(draft: ImageTextDraft): ImageTextCheck[] {
  const L = IMAGE_TEXT_LIMITS
  const title = draft.title.trim()
  const caption = draft.caption.trim()
  const longHeading = draft.pages.filter(p => p.heading.trim().length > L.headingMax)
  const longBody = draft.pages.filter(p => p.body.trim().length > L.bodyMax)
  const missingImage = draft.pages.filter(p => !p.image)
  const failedImage = draft.pages.filter(p => p.imageError)
  const emptyPage = draft.pages.filter(p => !p.heading.trim())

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
      ok: draft.pages.length >= L.pageMin && draft.pages.length <= L.pageMax,
      detail: `${draft.pages.length} 页（不含封面，建议 ${L.pageMin}~${L.pageMax}）`,
      level: 'warn',
    },
    {
      id: 'heading',
      label: '每页标题字数',
      ok: longHeading.length === 0,
      detail: longHeading.length
        ? `第 ${longHeading.map(p => p.id.replace('p', '')).join('、')} 页超过 ${L.headingMax} 字`
        : `都在 ${L.headingMax} 字以内`,
      level: 'error',
    },
    {
      id: 'body',
      label: '每页解释字数',
      ok: longBody.length === 0,
      detail: longBody.length
        ? `第 ${longBody.map(p => p.id.replace('p', '')).join('、')} 页超过 ${L.bodyMax} 字`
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
  ]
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
