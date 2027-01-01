/**
 * 模型价格表与费用估算（M6）
 *
 * 单位：元 / 百万 token。价格只是估算，界面必须同时显示 tokens 并标注「以官方账单为准」；
 * 未知模型不硬编价格：cost 返回 undefined 并标 estimated=true。
 */

export interface ModelPrice {
  inputPerMillion: number
  outputPerMillion: number
  currency: 'CNY' | 'USD'
}

/** 常见模型参考价（元/百万 token，按官方鱼骨API 常见渠道估算，可被远程配置 aiPrices 覆盖） */
export const DEFAULT_MODEL_PRICES: Record<string, ModelPrice> = {
  'gpt-4o-mini': { inputPerMillion: 1.1, outputPerMillion: 4.4, currency: 'CNY' },
  'gpt-4o': { inputPerMillion: 18, outputPerMillion: 72, currency: 'CNY' },
  'gpt-4.1-mini': { inputPerMillion: 3, outputPerMillion: 12, currency: 'CNY' },
  'gpt-4.1': { inputPerMillion: 15, outputPerMillion: 60, currency: 'CNY' },
  'deepseek-chat': { inputPerMillion: 2, outputPerMillion: 8, currency: 'CNY' },
  'deepseek-reasoner': { inputPerMillion: 4, outputPerMillion: 16, currency: 'CNY' },
  // v2.14 三档默认模型（按鱼骨 API 公开定价折算估算，元/百万 token）
  'deepseek-v4.1-flash': { inputPerMillion: 2.2, outputPerMillion: 8.6, currency: 'CNY' },
  'deepseek-v4-pro': { inputPerMillion: 9.5, outputPerMillion: 28.5, currency: 'CNY' },
  'gpt-6.3-astra': { inputPerMillion: 57.6, outputPerMillion: 288, currency: 'CNY' },
  'qwen-plus': { inputPerMillion: 0.8, outputPerMillion: 2, currency: 'CNY' },
  'qwen-max': { inputPerMillion: 2.4, outputPerMillion: 9.6, currency: 'CNY' },
  'glm-4-flash': { inputPerMillion: 0.1, outputPerMillion: 0.1, currency: 'CNY' },
  'claude-3-5-haiku': { inputPerMillion: 6, outputPerMillion: 30, currency: 'CNY' },
  'claude-sonnet-4': { inputPerMillion: 22, outputPerMillion: 110, currency: 'CNY' },
  'text-embedding-3-small': { inputPerMillion: 0.15, outputPerMillion: 0, currency: 'CNY' },
  'text-embedding-3-large': { inputPerMillion: 1, outputPerMillion: 0, currency: 'CNY' },
}

export interface EstimateCostInput {
  model: string
  promptTokens: number
  completionTokens: number
  /** 远程配置覆盖的价格表（与内置表合并，覆盖同名模型） */
  prices?: Record<string, ModelPrice> | null
}

export interface CostEstimate {
  /** 未知模型为 undefined */
  cost?: number
  currency?: 'CNY' | 'USD'
  /** 金额是否只是估算（未知模型或没有真实 usage 时 true） */
  estimated: boolean
  priceKnown: boolean
}

/** 按模型名查价：精确匹配优先，再按前缀匹配（去掉日期/版本后缀） */
export function findModelPrice(model: string, prices?: Record<string, ModelPrice> | null): ModelPrice | null {
  const table: Record<string, ModelPrice> = { ...DEFAULT_MODEL_PRICES, ...(prices || {}) }
  const name = (model || '').trim()
  if (!name) return null
  if (table[name]) return table[name]
  const lower = name.toLowerCase()
  for (const key of Object.keys(table)) {
    if (lower === key.toLowerCase()) return table[key]
  }
  // 例如 gpt-4o-mini-2024-07-18 → gpt-4o-mini
  const sortedKeys = Object.keys(table).sort((a, b) => b.length - a.length)
  for (const key of sortedKeys) {
    if (lower.startsWith(`${key.toLowerCase()}-`)) return table[key]
  }
  return null
}

export function estimateCost(input: EstimateCostInput): CostEstimate {
  const price = findModelPrice(input.model, input.prices)
  if (!price) return { estimated: true, priceKnown: false }
  const prompt = Math.max(0, input.promptTokens || 0)
  const completion = Math.max(0, input.completionTokens || 0)
  const raw = (prompt / 1_000_000) * price.inputPerMillion + (completion / 1_000_000) * price.outputPerMillion
  return {
    cost: Math.round(raw * 10000) / 10000,
    currency: price.currency,
    estimated: true,
    priceKnown: true,
  }
}
