/**
 * AI 搜索采信评分（AEO）
 *
 * M1 先固化数据结构，具体评分与修复建议在 M6 实现（core/src/aeo/score.ts）。
 * 评分维度来自 v4 方案 §7.4：答案可抽取 / 结构 / 实体一致 / 证据 / 新鲜度。
 */
export type AeoDimension = 'answerability' | 'structure' | 'entity' | 'evidence' | 'freshness'

export interface AeoIssue {
  id: string
  dim: AeoDimension
  quote?: string
  message: string
  fix?: 'rewrite' | 'add_faq' | 'add_summary' | 'unify_entity' | 'add_data'
}

export interface AeoScore {
  /** 0 - 100 */
  total: number
  dims: Record<AeoDimension, number>
  issues: AeoIssue[]
}

import type { ImageTextDraft } from '../compose/imagetext'

export interface AeoScoreInput {
  type: 'article' | 'imagetext'
  title: string
  summary?: string
  markdown?: string
  imageText?: ImageTextDraft
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

/**
 * 规则版 AI 采信评分（零成本，保存/编辑时即时可用）
 *
 * 5 维各 0~100：答案可抽取 / 结构 / 实体一致 / 证据密度 / 新鲜度。
 * AI 评审（judge）在后续里程碑叠加，本函数保证离线也有可操作反馈。
 */
export function scoreAeo(input: AeoScoreInput): AeoScore {
  const issues: AeoScore['issues'] = []
  const title = (input.title || '').trim()
  const summary = (input.summary || '').trim()

  if (input.type === 'imagetext') {
    const draft = input.imageText
    const pages = draft?.pages || []
    const headingsOk = pages.filter(p => p.heading && p.heading.length <= 14).length
    const bodiesOk = pages.filter(p => p.body && p.body.length <= 34).length
    const answerability = pages.length ? clamp(((headingsOk + bodiesOk) / (pages.length * 2)) * 100) : 20
    const structure = clamp((pages.length >= 4 && pages.length <= 9 ? 85 : 45) + (title.length > 0 && title.length <= 20 ? 15 : 0))
    const entity = clamp(title.length >= 4 ? 80 : 40)
    const evidence = clamp(/\d/.test(draft?.caption || '') || /\d/.test(pages.map(p => p.body).join('')) ? 75 : 45)
    const freshness = clamp(/更新|202\d|最新/.test(draft?.caption || '') ? 80 : 55)
    const dims = { answerability, structure, entity, evidence, freshness }
    const total = clamp((answerability + structure + entity + evidence + freshness) / 5)
    if (!title || title.length > 20) issues.push({ id: 'title', dim: 'structure', message: '标题需不超过 20 字且说清主题', fix: 'rewrite' })
    if (answerability < 70) issues.push({ id: 'page-text', dim: 'answerability', message: '部分页面标题超过 14 字或解释超过 34 字，手机上会挤成一团', fix: 'rewrite' })
    if (pages.length < 3) issues.push({ id: 'pages', dim: 'structure', message: '要点页少于 3 页，信息量偏薄', fix: 'add_faq' })
    if (evidence < 60) issues.push({ id: 'evidence', dim: 'evidence', message: '缺少具体数字或案例，可信度偏弱', fix: 'add_data' })
    return { total, dims, issues: issues.slice(0, 3) }
  }

  const markdown = input.markdown || ''
  const h2 = (markdown.match(/^##\s+/gm) || []).length
  const hasFaq = /(FAQ|常见问题|问答|Q\d|问题\s*\d)/i.test(markdown)
  const digitMatches = markdown.match(/\d+(?:\.\d+)?%?/g) || []
  const hasUpdate = /(更新|修订|最后编辑)|20\d\d年/.test(markdown + summary)

  const answerability = clamp((summary.length >= 20 && summary.length <= 180 ? 80 : summary ? 55 : 25) + (/结论|核心|一句话|先给答案|先说结论/.test(markdown.slice(0, 400)) ? 15 : 0))
  const structure = clamp(40 + Math.min(h2, 5) * 9 + (hasFaq ? 12 : 0) + (/^[-*\d]+[.、)]?\s/m.test(markdown) ? 8 : 0))
  const entity = clamp(title.length >= 6 && title.length <= 40 ? 85 : title ? 55 : 20)
  const evidence = clamp(30 + Math.min(digitMatches.length, 6) * 10 + (/(案例|客户|实测|数据|来源)/.test(markdown) ? 10 : 0))
  const freshness = clamp(hasUpdate ? 82 : 55)
  const dims = { answerability, structure, entity, evidence, freshness }
  const total = clamp((answerability + structure + entity + evidence + freshness) / 5)

  if (answerability < 65) {
    issues.push({ id: 'summary', dim: 'answerability', message: '缺少 20~180 字的结论摘要，AI 搜索不知道该摘哪句', fix: summary ? 'rewrite' : 'add_summary' })
  }
  if (h2 < 3) issues.push({ id: 'structure', dim: 'structure', message: '小标题少于 3 个，结构偏平，建议按问题拆节', fix: 'rewrite' })
  if (!hasFaq) issues.push({ id: 'faq', dim: 'structure', message: '没有 FAQ 问答段，建议补 2~3 个客户常问问题', fix: 'add_faq' })
  if (evidence < 65) issues.push({ id: 'data', dim: 'evidence', message: '具体数字、案例或来源偏少，可信度不足', fix: 'add_data' })
  if (freshness < 65) issues.push({ id: 'freshness', dim: 'freshness', message: '缺少更新时间或适用条件', fix: 'rewrite' })
  return { total, dims, issues: issues.slice(0, 3) }
}
