/**
 * 先看大纲（v5.2 编辑 v1）
 *
 * 3~6 个小节，每节 2~4 条要点 + 结尾行动引导；产出可编辑大纲，
 * 用户可以改完再「按大纲重写」（illustrated + outline）。
 */
import { extractJSON } from './client'
import { buildKnowledgePrompt } from '../knowledge/context'
import type { RetrievedContext } from '../knowledge/types'
import type { HotContext } from '../hot/types'
import type { ViralTemplate } from '../topics/types'

export interface ArticleOutlineSection {
  heading: string
  points: string[]
}

export interface ArticleOutlineResult {
  sections: ArticleOutlineSection[]
  cta: string
}

export interface ArticleOutlineInput {
  topic: string
  title?: string
  template?: { name: string; kind?: ViralTemplate['kind']; formula: string; example?: string }
  platform?: string
  hotContext?: HotContext
  knowledge?: RetrievedContext
}

const PLATFORM_NAMES: Record<string, string> = {
  zhihu: '知乎',
  weixin: '微信公众号',
  toutiao: '头条号',
  xiaohongshu: '小红书',
  baijiahao: '百家号',
  juejin: '掘金',
  csdn: 'CSDN',
  weibo: '微博',
  bilibili: '哔哩哔哩',
}

export function articleOutlinePrompt(input: ArticleOutlineInput): string {
  const lines: string[] = [`【选题】${input.topic.trim()}`]
  if (input.title) lines.push(`【标题】${input.title}`)
  if (input.platform) lines.push(`【目标平台】${PLATFORM_NAMES[input.platform] || input.platform}`)
  if (input.template) {
    lines.push(
      `【写作模板】${input.template.name}（${input.template.kind || '模板'}）：${input.template.formula}${
        input.template.example ? `；示例：${input.template.example}` : ''
      }`
    )
  }
  if (input.hotContext) {
    lines.push(`【热点背景】${input.hotContext.title}（热榜第 ${input.hotContext.rank} 位），有自然结合点才借势，不要硬蹭`)
  }
  const knowledgeBlock = input.knowledge ? `\n\n${buildKnowledgePrompt(input.knowledge)}\n` : ''

  return `你是资深中文内容编辑，请为下面这篇文章先出一个可编辑的大纲（只出大纲，不要写正文）。

${lines.join('\n')}${knowledgeBlock}
【要求】
1. 3~6 个小节，每节一个 heading（≤20 字，有信息量，不写「引言 / 正文 / 总结」这类空标题）。
2. 每节给 2~4 条 point（每条 ≤30 字，写清这一节的结论或例子）。
3. 最后给一条 cta（结尾行动引导，一句话，≤40 字）。
4. 不要编造数据、人名、机构名。
5. 只输出 JSON，不要解释、不要代码块标记：

{"sections":[{"heading":"小节标题","points":["要点一","要点二"]}],"cta":"结尾行动引导"}`
}

export function parseArticleOutline(raw: string): ArticleOutlineResult | null {
  const json = extractJSON<Record<string, unknown>>(raw)
  if (!json) return null
  const rawSections = Array.isArray(json.sections) ? json.sections : []
  const sections: ArticleOutlineSection[] = []
  for (const item of rawSections) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const heading = typeof record.heading === 'string' ? record.heading.trim().slice(0, 40) : ''
    if (!heading) continue
    const points = (Array.isArray(record.points) ? record.points : [])
      .map(point => (typeof point === 'string' ? point.trim().slice(0, 60) : ''))
      .filter(Boolean)
      .slice(0, 4)
    sections.push({ heading, points })
    if (sections.length >= 8) break
  }
  if (!sections.length) return null
  const cta = typeof json.cta === 'string' ? json.cta.trim().slice(0, 80) : ''
  return { sections, cta }
}
