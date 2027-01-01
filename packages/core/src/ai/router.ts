/**
 * AI 模型路由（M6）
 *
 * 用户只填 API Key，不再手选模型：按任务轻重自动路由到 light / standard / deep，
 * 用户可在「高级」里调节档位（economy / balanced / quality）或手动指定模型。
 * 默认模型表可被远程配置 aiDefaults 覆盖；读不到就用本地默认值。
 */

export type ModelTier = 'economy' | 'balanced' | 'quality'
export type TaskComplexity = 'light' | 'standard' | 'deep' | 'image' | 'embedding'

export interface AIDefaultModels {
  light: string
  standard: string
  deep: string
  image: string
  embedding: string
}

export const DEFAULT_AI_MODELS: AIDefaultModels = {
  light: 'gpt-4o-mini',
  standard: 'gpt-4o-mini',
  deep: 'gpt-4o',
  image: 'gpt-image-1',
  embedding: 'text-embedding-3-small',
}

/** 任务类型 → 复杂度档（与方案 §7.3 一致） */
const TASK_COMPLEXITY: Record<string, TaskComplexity> = {
  // light：短输出、低风险
  title: 'light',
  summary: 'light',
  tags: 'light',
  leadExtract: 'light',
  judge: 'light',
  // standard：结构化生成与改写
  draft: 'standard',
  rewrite: 'standard',
  brief: 'standard',
  adapt: 'standard',
  brandProfile: 'standard',
  aeoSimulate: 'standard',
  revise: 'standard',
  chat: 'standard',
  viralTopics: 'standard',
  viralExtract: 'standard',
  articleOutline: 'standard',
  // deep：长文 / 图文策划 / 周复盘
  illustrated: 'deep',
  imagetext: 'deep',
  weeklyReview: 'deep',
  policyPropose: 'deep',
  // 专用
  image: 'image',
  embedding: 'embedding',
}

export function complexityOfTask(taskType: string): TaskComplexity {
  return TASK_COMPLEXITY[taskType] || 'standard'
}

/** 档位调节：economy 逐级降（standard→light、deep→standard），quality 升（light/standard→deep），图片与向量不动 */
export function applyTier(complexity: TaskComplexity, tier: ModelTier): TaskComplexity {
  if (complexity === 'image' || complexity === 'embedding') return complexity
  if (tier === 'economy') {
    if (complexity === 'deep') return 'standard'
    if (complexity === 'standard') return 'light'
    return 'light'
  }
  if (tier === 'quality') {
    if (complexity === 'light' || complexity === 'standard') return 'deep'
    return 'deep'
  }
  return complexity
}

export interface ResolveModelInput {
  taskType: string
  tier?: ModelTier
  /** 远程配置覆盖的默认模型表（缺的字段回退本地默认） */
  defaults?: Partial<AIDefaultModels> | null
  /** 用户高级里手动指定的模型，优先级最高 */
  override?: string
}

export function resolveModel(input: ResolveModelInput): string {
  const override = (input.override || '').trim()
  if (override) return override
  const defaults: AIDefaultModels = { ...DEFAULT_AI_MODELS, ...(input.defaults || {}) }
  const complexity = applyTier(complexityOfTask(input.taskType), input.tier || 'balanced')
  return defaults[complexity] || DEFAULT_AI_MODELS[complexity]
}

/** 当前档位下，各复杂度对应的模型（用于设置页展示，不触发任何请求） */
export function describeRouting(tier: ModelTier = 'balanced', defaults?: Partial<AIDefaultModels> | null): Record<TaskComplexity, string> {
  const merged: AIDefaultModels = { ...DEFAULT_AI_MODELS, ...(defaults || {}) }
  const out = {} as Record<TaskComplexity, string>
  for (const base of ['light', 'standard', 'deep', 'image', 'embedding'] as TaskComplexity[]) {
    out[base] = merged[applyTier(base, tier)] || DEFAULT_AI_MODELS[base]
  }
  return out
}
