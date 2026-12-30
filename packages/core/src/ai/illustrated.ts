/**
 * 带插图的文章流水线（文章模式）
 *
 * 参考 `lukaizj/gzh-article-pipeline` 的成稿思路，但只保留「能自动生成带插图的文章」
 * 这一段：选题 → 大纲 → 正文 → 配图提示词 → 质检。发布、推草稿箱、后台复盘一概不做
 * （那些是那个项目的发布闭环，UGAEO 的发布链路在「发布」页）。
 *
 * 关键取舍：
 * - **一次调用产出全文 + 配图提示词**，而不是逐段多次请求。扩展里每次请求都要等 10~30s，
 *   分 6 段就是 6 次等待，用户早就关了页面。
 * - 配图不在这里直接生，只出提示词：生图模型可能没配、可能是慢模型，
 *   由调用方逐张生成并插进 Markdown，失败一张不影响全文。
 */
import { extractJSON } from './client'
import { buildKnowledgePrompt, readUsedRefIds, USED_REFS_OUTPUT_HINT } from '../knowledge/context'
import type { RetrievedContext } from '../knowledge/types'

export type ArticleTone = 'plain' | 'professional' | 'story' | 'sharp'

export const ARTICLE_TONE_LABEL: Record<ArticleTone, string> = {
  plain: '说人话',
  professional: '专业干货',
  story: '故事感',
  sharp: '锐评',
}

export interface ArticlePipelineInput {
  /** 主题 / 一句话选题 */
  topic: string
  /** 目标读者，留空则按「普通上班族」处理 */
  audience?: string
  tone?: ArticleTone
  /** 小节数量，3~6 */
  sections?: number
  /** 是否要求生成配图提示词 */
  withImages?: boolean
  /** v4：从本地知识库检索到的品牌事实/资料块 */
  knowledge?: RetrievedContext
}

/** 配图建议：挂在哪个小节后面，画什么 */
export interface ArticleImagePrompt {
  /** 对应的小节标题（## 后面的文字）；空串表示封面 */
  anchor: string
  prompt: string
}

export interface ArticlePipelineResult {
  title: string
  summary: string
  tags: string[]
  /** Markdown 正文（不含图片，图片由调用方插入） */
  markdown: string
  /** 封面 + 各节配图提示词 */
  images: ArticleImagePrompt[]
  /** AI 自评的一句话说明：这篇适合谁、看点在哪 */
  note?: string
  /** 模型实际引用的知识块编号（K1..），对应输入 knowledge 的 blocks */
  usedRefIds?: string[]
}

/** 单次生成的正文区间（对应公众号长图的实测舒适区） */
export const ARTICLE_WORD_RANGE: [number, number] = [950, 1300]

export function articlePipelinePrompt(input: ArticlePipelineInput): string {
  const audience = input.audience?.trim() || '普通上班族，非技术背景'
  const tone = ARTICLE_TONE_LABEL[input.tone || 'plain']
  const sections = Math.min(6, Math.max(3, input.sections || 4))

  return `你是资深中文新媒体主编，请写一篇可以直接发布的中文长文，并给出配图建议。

【选题】${input.topic.trim()}
【目标读者】${audience}
【语气】${tone}
【结构】${sections} 个小节

【硬性要求】
1. 标题 ≤ 26 字，具体、有信息量；不用「震惊」「必看」「颠覆」这类标题党词。
2. 正文 ${ARTICLE_WORD_RANGE[0]}~${ARTICLE_WORD_RANGE[1]} 个汉字，Markdown 格式，小节用 \`##\`。
3. 段落必须短：每段 2~3 行（约 40~80 字），禁止出现超过 120 字的大段。
4. 开头 150 字内不要抖出结论和产品名，先讲读者遇到的具体场景，留住完读率。
5. 面向普通人写作：不要写成参数说明书，专业术语出现时立刻用一句白话解释。
6. 不要编造具体数据、人名、机构名、研究引用；需要举例用「很多人」「常见情况」这类通用描述。
7. 不要出现「作为一名 AI」「本文将」「综上所述」这类套话。

【配图要求】
- 1 张封面（cover）+ 每个小节 1 张配图，共 ${sections + 1} 张。
- prompt 写成画面描述（中文，40~80 字）：主体、场景、构图、光线、风格，不要写文字标语。
- 配图不要出现人脸特写、真实品牌 Logo、真实人物姓名。

【输出格式】只输出 JSON，不要解释、不要代码块标记：
{"title":"标题","summary":"60~100 字摘要","tags":["标签1","标签2","标签3"],"markdown":"## 小节一\\n\\n正文……","images":[{"anchor":"","prompt":"封面画面描述"},{"anchor":"小节一","prompt":"这一节的画面描述"}],"note":"一句话说明这篇适合谁"${input.knowledge ? ',"usedRefIds":["K1"]' : ''}}${input.knowledge ? `\n\n${buildKnowledgePrompt(input.knowledge)}\n${USED_REFS_OUTPUT_HINT}` : ''}`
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
    .slice(0, 6)
}

function asImages(value: unknown): ArticleImagePrompt[] {
  if (!Array.isArray(value)) return []
  return value
    .map(item => {
      if (!item || typeof item !== 'object') return null
      const record = item as Record<string, unknown>
      const prompt = asString(record.prompt)
      if (!prompt) return null
      return { anchor: asString(record.anchor).replace(/^#+\s*/, ''), prompt }
    })
    .filter((item): item is ArticleImagePrompt => item !== null)
    .slice(0, 8)
}

/** 解析模型返回；解析不出来返回 null，让调用方报错而不是静默产出半成品 */
export function parseArticlePipeline(raw: string): ArticlePipelineResult | null {
  const json = extractJSON<Record<string, unknown>>(raw)
  if (!json) return null

  const markdown = asString(json.markdown)
  const title = asString(json.title)
  if (!markdown || !title) return null

  const usedRefIds = readUsedRefIds(json)
  return {
    title,
    summary: asString(json.summary),
    tags: asTags(json.tags),
    markdown,
    images: asImages(json.images),
    note: asString(json.note) || undefined,
    ...(usedRefIds.length ? { usedRefIds } : {}),
  }
}

// ── 质检（9 项，对应 gzh 的 validate_article 思路）────────────────

export interface ArticleCheck {
  id: string
  label: string
  ok: boolean
  /** 不通过时给用户看的具体数字或建议 */
  detail: string
  /** warn 不影响发布，只是提醒 */
  level: 'error' | 'warn'
}

const AI_SMELL_WORDS = [
  '本文将',
  '综上所述',
  '作为一名',
  '值得注意的是',
  '总的来说',
  '在当今',
  '随着时代的发展',
  '总而言之',
  '赋能',
  '抓手',
]

/** 纯汉字数（去掉标点、空白、代码、链接、图片） */
export function countChinese(markdown: string): number {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[^\u4e00-\u9fa5]/g, '')
  return text.length
}

/** 最长自然段字数（按空行分段） */
export function longestParagraph(markdown: string): number {
  const paragraphs = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\n\s*\n/)
    .map(p => p.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/^\s*#{1,6}\s+/gm, '').trim())
    .filter(p => p && !p.startsWith('>'))
  return paragraphs.reduce((max, p) => Math.max(max, p.replace(/\s/g, '').length), 0)
}

export function sectionCount(markdown: string): number {
  return (markdown.match(/^\s*##\s+\S+/gm) || []).length
}

export function imageCount(markdown: string): number {
  return (markdown.match(/!\[[^\]]*\]\([^)]+\)/g) || []).length
}

/** alt 重复检查：同一句 alt 出现多次，多半是复制粘贴留下的 */
export function duplicatedAlts(markdown: string): string[] {
  const alts = [...markdown.matchAll(/!\[([^\]]*)\]\([^)]+\)/g)].map(m => m[1].trim())
  const seen = new Map<string, number>()
  for (const alt of alts) {
    if (!alt) continue
    seen.set(alt, (seen.get(alt) || 0) + 1)
  }
  return [...seen.entries()].filter(([, n]) => n > 1).map(([alt]) => alt)
}

export function findAISmell(markdown: string): string[] {
  return AI_SMELL_WORDS.filter(word => markdown.includes(word))
}

/**
 * 文章质检
 *
 * 只在「编辑器中已有正文」时跑，不阻断保存：文章是草稿还是成稿由用户决定，
 * 这里的作用是把「发布后才会发现的问题」提前摆到眼前。
 */
export function checkArticle(markdown: string, title: string): ArticleCheck[] {
  const words = countChinese(markdown)
  const longest = longestParagraph(markdown)
  const sections = sectionCount(markdown)
  const images = imageCount(markdown)
  const smells = findAISmell(markdown)
  const dupAlts = duplicatedAlts(markdown)
  const head = markdown.replace(/^\s*#{1,6}\s+.+$/m, '').slice(0, 300)

  return [
    {
      id: 'title',
      label: '标题长度',
      ok: title.trim().length > 0 && title.trim().length <= 26,
      detail: title.trim() ? `${title.trim().length} 字（建议 ≤ 26）` : '还没有标题',
      level: 'error',
    },
    {
      id: 'words',
      label: '正文字数',
      ok: words >= ARTICLE_WORD_RANGE[0] && words <= ARTICLE_WORD_RANGE[1],
      detail: `${words} 字（建议 ${ARTICLE_WORD_RANGE[0]}~${ARTICLE_WORD_RANGE[1]}）`,
      level: 'warn',
    },
    {
      id: 'paragraph',
      label: '段落长度',
      ok: longest > 0 && longest <= 120,
      detail: `最长一段 ${longest} 字（建议 ≤ 120，手机上一屏一段）`,
      level: 'warn',
    },
    {
      id: 'sections',
      label: '小节数量',
      ok: sections >= 3 && sections <= 8,
      detail: sections ? `${sections} 个 ## 小节` : '没有小节，建议用 ## 分节',
      level: 'warn',
    },
    {
      id: 'images',
      label: '配图数量',
      ok: images >= 2,
      detail: images ? `${images} 张` : '还没有配图，建议封面 + 每节一张',
      level: 'warn',
    },
    {
      id: 'alt',
      label: '图片说明不重复',
      ok: dupAlts.length === 0,
      detail: dupAlts.length ? `重复的 alt：${dupAlts.slice(0, 3).join('、')}` : '没有重复',
      level: 'warn',
    },
    {
      id: 'smell',
      label: 'AI 味用词',
      ok: smells.length === 0,
      detail: smells.length ? `出现「${smells.slice(0, 4).join('」「')}」` : '没有明显套话',
      level: 'warn',
    },
    {
      id: 'spoiler',
      label: '开头不剧透',
      ok: !/(所以|因此|结论是|答案是)/.test(head),
      detail: '前 300 字出现结论词，容易掉完读率',
      level: 'warn',
    },
    {
      id: 'tags',
      label: '标签数量',
      ok: true,
      detail: '标签在发布时按平台规则生成',
      level: 'warn',
    },
  ]
}

/** 质检得分（0~100）：error 记 10 分，warn 记 5 分 */
export function checkScore(checks: ArticleCheck[]): number {
  const total = checks.reduce((sum, c) => sum + (c.level === 'error' ? 10 : 5), 0)
  const lost = checks.reduce((sum, c) => (c.ok ? sum : sum + (c.level === 'error' ? 10 : 5)), 0)
  return total === 0 ? 100 : Math.round(((total - lost) / total) * 100)
}

/**
 * 把生成好的图片插回 Markdown
 *
 * - anchor 为空 = 封面，插在正文最前面；
 * - anchor 命中 `## 小节` 就插在该小节标题之后，找不到就追加到末尾 ——
 *   宁可位置不完美，也不能把图吞掉（用户看不到图会以为生图失败）。
 */
export function applyImages(
  markdown: string,
  prompts: ArticleImagePrompt[],
  urls: Array<string | null>,
): string {
  if (!prompts.length) return markdown
  const cover: string[] = []
  const insertAfter = new Map<string, string[]>()

  prompts.forEach((prompt, index) => {
    const url = urls[index]
    if (!url) return
    const alt = prompt.anchor || '封面图'
    const snippet = `![${alt}](${url})`
    if (!prompt.anchor) {
      cover.push(snippet)
      return
    }
    const list = insertAfter.get(prompt.anchor) || []
    list.push(snippet)
    insertAfter.set(prompt.anchor, list)
  })

  const lines = markdown.split('\n')
  const out: string[] = []
  const used = new Set<string>()

  for (const line of lines) {
    out.push(line)
    const heading = line.match(/^\s*##\s+(.+?)\s*$/)
    if (!heading) continue
    const title = heading[1].trim()
    const snippets = insertAfter.get(title)
    if (!snippets) continue
    out.push('', ...snippets, '')
    used.add(title)
  }

  // 没匹配到小节的图，追加到末尾
  for (const [title, snippets] of insertAfter) {
    if (used.has(title)) continue
    out.push('', ...snippets, '')
  }

  if (cover.length) out.unshift(...cover, '')

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
