/**
 * 本地算力账本（M6，IndexedDB usageLedger）
 *
 * 每次 AI 任务成功后记一条：任务类型 / 模型 / tokens / 估算费用 / 关联项目。
 * 只存计费字段，不存任何正文或 Key。
 */
import { estimateCost, summarizeUsage, type UsageRecord, type UsageSummary } from '@ugaeo/core'
import { dbGetAll, dbPut, serialWrite } from '../db/db'

export const REMOTE_AI_PRICES_KEY = 'remoteAiPrices'

export interface RecordUsageInput {
  taskType: string
  model: string
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
  imageCount?: number
  projectId?: string
  source?: 'official' | 'custom'
  at?: number
}

async function readRemotePrices(): Promise<Record<string, { inputPerMillion: number; outputPerMillion: number; currency: 'CNY' | 'USD' }> | null> {
  try {
    const stored = await chrome.storage.local.get(REMOTE_AI_PRICES_KEY)
    const value = stored[REMOTE_AI_PRICES_KEY]
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}

export async function recordUsage(input: RecordUsageInput): Promise<UsageRecord> {
  const at = input.at ?? Date.now()
  const promptTokens = Math.max(0, Math.round(input.promptTokens || 0))
  const completionTokens = Math.max(0, Math.round(input.completionTokens || 0))
  const totalTokens = Math.max(0, Math.round(input.totalTokens || promptTokens + completionTokens))
  const prices = input.imageCount ? null : await readRemotePrices()
  const cost = input.imageCount
    ? { cost: undefined as number | undefined, currency: undefined as 'CNY' | 'USD' | undefined, estimated: true, priceKnown: false }
    : estimateCost({ model: input.model, promptTokens, completionTokens, prices })
  const record: UsageRecord = {
    id: `usage-${at}-${Math.random().toString(36).slice(2, 8)}`,
    at,
    taskType: input.taskType,
    model: input.model,
    promptTokens,
    completionTokens,
    totalTokens,
    ...(input.imageCount ? { imageCount: Math.round(input.imageCount) } : {}),
    ...(cost.cost !== undefined ? { cost: cost.cost } : {}),
    ...(cost.currency ? { currency: cost.currency } : {}),
    costEstimated: cost.estimated,
    priceKnown: cost.priceKnown,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    source: input.source || 'official',
  }
  await serialWrite(() => dbPut('usageLedger', record))
  return record
}

export async function listUsage(): Promise<UsageRecord[]> {
  const all = await dbGetAll<UsageRecord>('usageLedger')
  return all.sort((a, b) => b.at - a.at)
}

export async function getUsageSummary(now = Date.now()): Promise<UsageSummary> {
  return summarizeUsage(await listUsage(), now)
}

/** 生成后才创建项目：把这段时间内没有归属的用量挂到新项目上 */
export async function attachRecentUsageToProject(projectId: string, since: number): Promise<number> {
  const records = await listUsage()
  const targets = records.filter(r => !r.projectId && r.at >= since)
  if (!targets.length) return 0
  await serialWrite(async () => {
    for (const record of targets) {
      await dbPut('usageLedger', { ...record, projectId })
    }
  })
  return targets.length
}
