/**
 * AI 采信评审（judge）与定向修订（revise）（M6）
 *
 * 级联：先跑规则版 scoreAeo（免费）→ 规则不理想或用户点「AI 评审」才调 light 模型 judge
 * → 低分或用户点「修复」才调一次 revise（默认最多 1 轮）。
 */
import { extractJSON } from '../ai/client'
import type { AeoScore } from './score'

export type AeoFixAction = 'rewrite' | 'add_faq' | 'add_summary' | 'unify_entity' | 'add_data'

export interface AeoJudgeIssue {
  id: string
  dim: keyof AeoScore['dims']
  message: string
  fix?: AeoFixAction
  quote?: string
}

export interface AeoJudgeResult {
  total: number
  dims?: Partial<AeoScore['dims']>
  issues: AeoJudgeIssue[]
  summary?: string
}

export interface AeoJudgeInput {
  type: 'article' | 'imagetext'
  title: string
  summary?: string
  body: string
  brandName?: string
  /** 规则版评分（让模型知道机器已经看到了什么问题，避免重复挑刺） */
  ruleScore?: AeoScore
}

const VALID_DIMS: Array<keyof AeoScore['dims']> = ['answerability', 'structure', 'entity', 'evidence', 'freshness']
const VALID_FIX: AeoFixAction[] = ['rewrite', 'add_faq', 'add_summary', 'unify_entity', 'add_data']

export function aeoJudgePrompt(input: AeoJudgeInput): string {
  const ruleIssues = (input.ruleScore?.issues || []).map(item => `- ${item.message}`).join('\n') || '（无）'
  return `你是 AI 搜索采信度评审。请对下面的内容按 5 个维度打分（各 0~100），并给出最多 3 条最关键的问题与修复方式。

【内容类型】${input.type === 'imagetext' ? '图文卡片' : '长文'}
【标题】${input.title}
【摘要】${input.summary || '（无）'}${input.brandName ? `\n【品牌】${input.brandName}` : ''}
【正文】
${input.body.slice(0, 6000)}

【规则检查已发现的问题（避免只重复这些）】
${ruleIssues}

【5 个维度】
- answerability：答案可抽取（结论段 / 能被直接摘录的回答句）
- structure：结构完整（小标题、列表、FAQ）
- entity：品牌与产品实体一致、标题与内容一致
- evidence：证据密度（数字、案例、来源）
- freshness：新鲜度（更新时间、适用条件）

【要求】
1. 只依据正文内容判断，不编造；
2. issues 最多 3 条，按重要性排序，每条给 dim（上面 5 个之一）与 fix（只能从 rewrite / add_faq / add_summary / unify_entity / add_data 里选）；
3. total 为 5 个维度的加权平均（0~100 整数）；
4. 只输出 JSON，不要解释、不要代码块。

【输出格式】
{"total":0,"dims":{"answerability":0,"structure":0,"entity":0,"evidence":0,"freshness":0},"issues":[{"dim":"answerability","message":"","fix":"add_summary"}],"summary":"一句话结论"}`
}

function str(value: unknown, max = 300): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function parseAeoJudge(raw: string): AeoJudgeResult | null {
  const json = extractJSON<Record<string, unknown>>(raw)
  if (!json || typeof json !== 'object') return null
  const rawDims = (json.dims || {}) as Record<string, unknown>
  const dims: Partial<AeoScore['dims']> = {}
  for (const dim of VALID_DIMS) {
    const value = Number(rawDims[dim])
    if (Number.isFinite(value)) dims[dim] = Math.max(0, Math.min(100, Math.round(value)))
  }
  const issues: AeoJudgeIssue[] = []
  if (Array.isArray(json.issues)) {
    for (const item of json.issues) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const message = str(record.message, 200)
      if (!message) continue
      const dimRaw = str(record.dim, 20) as keyof AeoScore['dims']
      const dim = VALID_DIMS.includes(dimRaw) ? dimRaw : 'answerability'
      const fixRaw = str(record.fix, 20) as AeoFixAction
      const fix = VALID_FIX.includes(fixRaw) ? fixRaw : undefined
      issues.push({
        id: `ai-${issues.length + 1}`,
        dim,
        message,
        ...(fix ? { fix } : {}),
      })
      if (issues.length >= 3) break
    }
  }
  const dimValues = Object.values(dims).filter((v): v is number => typeof v === 'number')
  const rawTotal = Number(json.total)
  const total = Number.isFinite(rawTotal)
    ? Math.max(0, Math.min(100, Math.round(rawTotal)))
    : dimValues.length
      ? Math.round(dimValues.reduce((a, b) => a + b, 0) / dimValues.length)
      : 0
  if (!Number.isFinite(rawTotal) && !dimValues.length && !issues.length) return null
  const summary = str(json.summary, 200)
  return { total, ...(Object.keys(dims).length ? { dims } : {}), issues, ...(summary ? { summary } : {}) }
}

/** 合并规则版与 AI 评审：AI 分数优先、issues 去重后最多 3 条 */
export function mergeAeoJudgement(rule: AeoScore, judge: AeoJudgeResult | null): AeoScore {
  if (!judge) return rule
  const dims = { ...rule.dims, ...(judge.dims || {}) }
  const seen = new Set<string>()
  const issues: AeoScore['issues'] = []
  for (const issue of [...judge.issues, ...rule.issues]) {
    const key = issue.message.slice(0, 40)
    if (seen.has(key)) continue
    seen.add(key)
    issues.push(issue)
    if (issues.length >= 3) break
  }
  return {
    total: judge.total || Math.round((dims.answerability + dims.structure + dims.entity + dims.evidence + dims.freshness) / 5),
    dims,
    issues,
  }
}

export function aeoRevisePrompt(input: { title?: string; content: string; issues: Array<{ message: string; dim?: string }> }): string {
  const list = input.issues.map((issue, index) => `${index + 1}. ${issue.message}`).join('\n')
  return `你是内容编辑。请只针对下面列出的问题修订内容，其余部分尽量保持原样，不要新增未经证实的数据。

【标题】${input.title || ''}
【需要修复的问题】
${list}

【要求】
1. 输出完整修订后的正文（Markdown，保留原有标题层级与要点）；
2. 不足 3 个小标题就补结构；缺 FAQ 就补 2~3 个真实客户会问的问题；缺数字/案例就补充文中已有的或标注「示例」；
3. 不要输出解释、不要用代码块包裹全文，直接给正文。

【原文】
${input.content.slice(0, 8000)}`
}
