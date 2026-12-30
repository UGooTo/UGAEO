/**
 * 算力账本记录（M6）
 *
 * 每次 AI 调用（文本 / 生图 / 向量）成功后落一条；存在本地 IndexedDB usageLedger，
 * 不含任何正文，只记录计费相关字段。
 */
export interface UsageRecord {
  id: string
  at: number
  taskType: string
  model: string
  promptTokens: number
  completionTokens: number
  totalTokens: number
  imageCount?: number
  cost?: number
  currency?: 'CNY' | 'USD'
  costEstimated: boolean
  priceKnown?: boolean
  projectId?: string
  source: 'official' | 'custom'
}

export interface UsageSummary {
  monthTokens: number
  monthCost: number
  monthCalls: number
  unknownPriceCalls: number
  byTask: Array<{ taskType: string; calls: number; tokens: number; cost: number }>
  recent: UsageRecord[]
}

function monthKey(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${d.getMonth()}`
}

/** 汇总某个月的算力消耗（纯函数；未知价格模型的费用不计入金额但单独计数提醒） */
export function summarizeUsage(records: UsageRecord[], now = Date.now(), recentLimit = 20): UsageSummary {
  const key = monthKey(now)
  const byTask = new Map<string, { calls: number; tokens: number; cost: number }>()
  let monthTokens = 0
  let monthCost = 0
  let monthCalls = 0
  let unknownPriceCalls = 0

  for (const record of records) {
    if (monthKey(record.at) !== key) continue
    monthCalls += 1
    monthTokens += record.totalTokens || 0
    if (record.cost !== undefined) monthCost += record.cost
    if (record.priceKnown === false) unknownPriceCalls += 1
    const row = byTask.get(record.taskType) || { calls: 0, tokens: 0, cost: 0 }
    row.calls += 1
    row.tokens += record.totalTokens || 0
    row.cost += record.cost || 0
    byTask.set(record.taskType, row)
  }

  return {
    monthTokens,
    monthCost: Math.round(monthCost * 10000) / 10000,
    monthCalls,
    unknownPriceCalls,
    byTask: [...byTask.entries()]
      .map(([taskType, row]) => ({ taskType, ...row }))
      .sort((a, b) => b.tokens - a.tokens || b.calls - a.calls)
      .slice(0, 5),
    recent: [...records].sort((a, b) => b.at - a.at).slice(0, recentLimit),
  }
}

/** 是否超过本月预算提醒线（仅提醒，不阻断；budget 单位与费用一致为元） */
export function isBudgetExceeded(monthCost: number, alert?: number): boolean {
  return typeof alert === 'number' && alert > 0 && monthCost >= alert
}
