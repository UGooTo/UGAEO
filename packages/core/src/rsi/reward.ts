/**
 * RSI 奖励函数（纯函数、不用 AI）
 *
 * 奖励以「有效询盘 / 成交」为核心，阅读互动权重很低，避免标题党刷量拿高奖励。
 * guardrails：发布成功率 ≥ 80%，每条有效询盘成本不超过基线的 1.5 倍。
 */
export interface RewardInput {
  qualifiedLeads: number
  wonDeals: number
  inquiries: number
  interactions: number
  publishSuccess: number
  publishFailures: number
}

export function rewardScore(input: RewardInput): number {
  const q = Number.isFinite(input.qualifiedLeads) ? input.qualifiedLeads : 0
  const w = Number.isFinite(input.wonDeals) ? input.wonDeals : 0
  const i = Number.isFinite(input.inquiries) ? input.inquiries : 0
  const inter = Number.isFinite(input.interactions) ? input.interactions : 0
  const ok = Number.isFinite(input.publishSuccess) ? input.publishSuccess : 0
  const fail = Number.isFinite(input.publishFailures) ? input.publishFailures : 0
  return (
    Math.round((10 * q + 30 * w + 3 * i + 0.2 * inter + 1 * ok - 2 * fail) * 100) / 100
  )
}

export interface GuardrailInput {
  publishSuccessRate: number
  costPerQualifiedLead?: number | null
  /** 基线每条有效询盘成本（没有基线时不校验成本护栏） */
  baselineCostPerQualifiedLead?: number | null
}

export interface GuardrailResult {
  ok: boolean
  failures: string[]
}

export function checkGuardrails(input: GuardrailInput): GuardrailResult {
  const failures: string[] = []
  if (!(input.publishSuccessRate >= 0.8)) {
    failures.push(`发布成功率 ${(input.publishSuccessRate * 100).toFixed(0)}% 低于 80%`)
  }
  if (
    typeof input.costPerQualifiedLead === 'number' &&
    typeof input.baselineCostPerQualifiedLead === 'number' &&
    input.baselineCostPerQualifiedLead > 0 &&
    input.costPerQualifiedLead > input.baselineCostPerQualifiedLead * 1.5
  ) {
    failures.push('每条有效询盘成本超过基线的 1.5 倍')
  }
  return { ok: failures.length === 0, failures }
}
