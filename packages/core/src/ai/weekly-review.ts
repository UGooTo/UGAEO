/**
 * 周复盘（M5）
 *
 * 输入是确定性 digest（已经聚合好的数据），模型只负责「结论 + 下一步动作」。
 * 动作类型有白名单，避免模型编出系统不会执行的动作。
 */
import { extractJSON } from './client'
import type { ReviewAction } from '../insights/types'

export const REVIEW_ACTION_TYPES: ReviewAction['type'][] = [
  'create_next',
  'adjust_presets',
  'experiment_title',
  'add_knowledge',
  'fix_platform',
  'text',
]

export interface WeeklyReviewParsed {
  summary: string
  findings: string[]
  actions: Array<{
    type: ReviewAction['type']
    title: string
    reason: string
    projectId?: string
    platform?: string
  }>
}

export function weeklyReviewPrompt(digestText: string): string {
  return `你是内容增长顾问。下面是本周由系统聚合出来的确定性数据（digest）。请基于数据写复盘并给出下一轮可执行动作。

【本周数据】
${digestText}

【硬性要求】
1. summary 用 80~200 字说清：本周什么有效、什么无效、下周最该做什么；必须引用数据里的具体数字，数据不足直接说样本不足；
2. findings 3~5 条，每条一句话，写「发现 + 依据」；
3. actions 2~5 条，type 只能从这些里选：
   - create_next：基于某篇内容做下一版（必须给 projectId，从 top/bottom 的 projectId 里选）
   - adjust_presets：调整发布平台分组或默认平台
   - experiment_title：给某篇内容换标题角度（给 projectId）
   - add_knowledge：补充品牌资料或知识库
   - fix_platform：处理某个平台的发布失败/登录问题（给 platform）
   - text：只是建议，无法自动执行
4. 每条动作写清 title（20 字内）与 reason（为什么，带依据）；
5. 只输出 JSON，不要解释、不要代码块。

【输出格式】
{"summary":"","findings":[""],"actions":[{"type":"create_next","title":"","reason":"","projectId":"","platform":""}]}`
}

function str(value: unknown, max = 300): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function parseWeeklyReview(raw: string): WeeklyReviewParsed | null {
  const json = extractJSON<Record<string, unknown>>(raw)
  if (!json || typeof json !== 'object') return null
  const summary = str(json.summary, 800)
  const findings = Array.isArray(json.findings)
    ? json.findings.map(item => str(item, 200)).filter(Boolean).slice(0, 6)
    : []
  const actions: WeeklyReviewParsed['actions'] = []
  if (Array.isArray(json.actions)) {
    for (const item of json.actions) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const typeRaw = str(record.type, 30) as ReviewAction['type']
      const type = REVIEW_ACTION_TYPES.includes(typeRaw) ? typeRaw : 'text'
      const title = str(record.title, 80)
      if (!title) continue
      const reason = str(record.reason, 240)
      const projectId = str(record.projectId, 120) || undefined
      const platform = str(record.platform, 40) || undefined
      actions.push({
        type,
        title,
        reason,
        ...(projectId ? { projectId } : {}),
        ...(platform ? { platform } : {}),
      })
      if (actions.length >= 6) break
    }
  }
  if (!summary && findings.length === 0 && actions.length === 0) return null
  return { summary, findings, actions }
}
