/**
 * AI 预演回答（M6，P1 首批）
 *
 * 思路：假设用户会向 AI 搜索问 3~5 个问题，检查当前内容能不能被直接引用作答；
 * 答不上来的就是内容缺口（gap），建议按缺口补段落或 FAQ。
 */
import { extractJSON } from '../ai/client'
import type { ImageTextDraft } from '../compose/imagetext'

export interface AeoSimulateInput {
  type: 'article' | 'imagetext'
  title: string
  summary?: string
  /** 长文传 Markdown */
  markdown?: string
  /** 图文传草稿（会拼成文字） */
  imageText?: ImageTextDraft
  brandName?: string
}

export interface AeoSimulatedQuery {
  q: string
  answered: boolean
  quote?: string
  gap?: string
}

export interface AeoSimulateResult {
  queries: AeoSimulatedQuery[]
  score: number
  suggestions: string[]
}

function bodyTextOf(input: AeoSimulateInput): string {
  if (input.type === 'imagetext' && input.imageText) {
    const lines = input.imageText.pages.map((page, index) => `第${index + 1}页：${page.heading}｜${page.body}`)
    return [`标题：${input.imageText.title}`, `文案：${input.imageText.caption}`, ...lines].join('\n')
  }
  return input.markdown || ''
}

export function aeoSimulatePrompt(input: AeoSimulateInput): string {
  const brand = input.brandName ? `\n【品牌】${input.brandName}` : ''
  return `你是 AI 搜索（豆包 / 元宝 / DeepSeek / 文心等）的内容采信评估员。
假设潜在客户会围绕下面的主题向 AI 提问，请判断这篇内容能否被 AI 直接摘录作答。

【内容类型】${input.type === 'imagetext' ? '图文卡片' : '长文'}
【标题】${input.title}
【摘要】${input.summary || '（无）'}${brand}
【正文】
${bodyTextOf(input).slice(0, 6000)}

【要求】
1. 站在真实用户角度提出 3~5 个问题（口语化，包含价格/效果/对比/怎么选等真实搜索意图）；
2. 对每个问题判断内容里是否有可直接引用的答案：有就 answered=true 并给出原文中的 quote（≤60 字）；没有就 answered=false 并写清 gap（缺什么信息）；
3. score 给 0~100 的采信分（问题平均被回答的比例越高、引文越直接，分数越高）；
4. suggestions 给 2~4 条具体修改建议（补哪段、加什么数据或 FAQ）；不要编造内容里没有的数字。
5. 只输出 JSON，不要解释、不要代码块。

【输出格式】
{"queries":[{"q":"","answered":true,"quote":"","gap":""}],"score":0,"suggestions":[""]}`
}

function str(value: unknown, max = 300): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function parseAeoSimulate(raw: string): AeoSimulateResult | null {
  const json = extractJSON<Record<string, unknown>>(raw)
  if (!json || typeof json !== 'object') return null
  const queries: AeoSimulatedQuery[] = []
  if (Array.isArray(json.queries)) {
    for (const item of json.queries) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const q = str(record.q, 160)
      if (!q) continue
      const answered = record.answered === true
      const quote = str(record.quote, 160)
      const gap = str(record.gap, 200)
      queries.push({
        q,
        answered,
        ...(quote ? { quote } : {}),
        ...(gap ? { gap } : {}),
      })
      if (queries.length >= 5) break
    }
  }
  if (!queries.length) return null
  const rawScore = Number(json.score)
  const answeredRatio = queries.filter(q => q.answered).length / queries.length
  const score = Number.isFinite(rawScore)
    ? Math.max(0, Math.min(100, Math.round(rawScore)))
    : Math.round(answeredRatio * 100)
  const suggestions = Array.isArray(json.suggestions)
    ? json.suggestions.map(item => str(item, 200)).filter(Boolean).slice(0, 5)
    : []
  return { queries, score, suggestions }
}
