/**
 * AI 模型路由（M6 → v2.14 按档位整包指定）
 *
 * 用户只填 API Key，默认不选模型：按「模型档位」直接决定文本 / 推理与生图模型：
 *   - 省算力 economy ：deepseek-v4.1-flash + 豆包 Seedream 5.5
 *   - 均衡 balanced（默认）：deepseek-v4-pro + 豆包 Seedream 5.5
 *   - 高质量 quality ：GPT 最新旗舰 + GPT 最新生图
 *
 * 优先从「拉取到的模型库」里按同一口径挑在架的最新款（`pickTierModel`），
 * 没拉过模型库时回退 `TIER_MODEL_DEFAULTS` 里核定的模型 ID。
 * 远程配置 `aiDefaults` 仍可按复杂度（light/standard/deep/image/embedding）覆盖，兼容老配置。
 */
import type { ModelCatalog } from './model-catalog'

export type ModelTier = 'economy' | 'balanced' | 'quality'
export type TaskComplexity = 'light' | 'standard' | 'deep' | 'image' | 'embedding'
export type TierModelKind = 'text' | 'image'

export interface AIDefaultModels {
  light: string
  standard: string
  deep: string
  image: string
  embedding: string
}

/** 向量模型（知识库检索用，与档位无关） */
export const EMBEDDING_MODEL = 'text-embedding-3-small'

export interface TierModelDefaults {
  /** AI 逻辑 / 文本（含识图与推理） */
  text: string
  /** 生图 / 成片 */
  image: string
}

/**
 * 三档默认模型（2027-01 按鱼骨 API 在架模型核定）
 *
 * 只作「没拉取模型库时的兜底」；拉取模型库后 pickTierModel 会按同一口径挑在架的最新款。
 */
export const TIER_MODEL_DEFAULTS: Record<ModelTier, TierModelDefaults> = {
  economy: { text: 'deepseek-v4.1-flash', image: 'doubao-seedream-5-5-261028' },
  balanced: { text: 'deepseek-v4-pro', image: 'doubao-seedream-5-5-261028' },
  quality: { text: 'gpt-6.3-astra', image: 'gpt-image-2.6-sunburst' },
}

/** 兼容旧调用方：默认表即「均衡」档位 */
export const DEFAULT_AI_MODELS: AIDefaultModels = {
  light: TIER_MODEL_DEFAULTS.balanced.text,
  standard: TIER_MODEL_DEFAULTS.balanced.text,
  deep: TIER_MODEL_DEFAULTS.balanced.text,
  image: TIER_MODEL_DEFAULTS.balanced.image,
  embedding: EMBEDDING_MODEL,
}

export interface ModelCatalogLite {
  chat?: string[]
  image?: string[]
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

function normalizeTier(tier?: ModelTier): ModelTier {
  return tier === 'economy' || tier === 'quality' ? tier : 'balanced'
}

/* ---------------------- 从拉取到的模型库里挑档位默认模型 ---------------------- */

/** GPT 文本模型里要排除的非对话 / 低配 / 专用型号 */
const GPT_CHAT_EXCLUDE = /(image|audio|realtime|transcribe|tts|embedding|search|codex|mini|nano|lite|oss|safeguard|chat-latest)/i
/** 同版本下旗舰程度：astra 旗舰 > pro > sol 主力 > terra 均衡 > luna 轻量 */
const GPT_CHAT_VARIANT_RANK: Record<string, number> = { astra: 5, pro: 4, sol: 3, terra: 2, luna: 1 }
/** GPT 生图同版本下：sunburst 高画质 > 其它 > flare 极速经济 */
const GPT_IMAGE_VARIANT_RANK: Record<string, number> = { sunburst: 3, flare: 1 }

interface ParsedModel {
  id: string
  major: number
  minor: number
  rank: number
  dated: boolean
}

function sortVersionedDesc(a: ParsedModel, b: ParsedModel): number {
  return (
    b.major - a.major ||
    b.minor - a.minor ||
    b.rank - a.rank ||
    Number(a.dated) - Number(b.dated) ||
    a.id.localeCompare(b.id)
  )
}

/** 挑最新的 GPT 文本 / 推理模型（如 gpt-6.3-astra；出现 gpt-6.4-sol 会优先 6.4） */
function pickLatestGptChat(list: string[]): string | null {
  const candidates: ParsedModel[] = []
  for (const id of list) {
    const m = /^gpt[-_.]?(\d+)(?:\.(\d+))?(?:[-_.](.+))?$/i.exec(id)
    if (!m) continue
    if (GPT_CHAT_EXCLUDE.test(id)) continue
    const suffix = (m[3] || '').toLowerCase()
    const variant = suffix.split(/[-_.]/)[0] || ''
    candidates.push({
      id,
      major: Number(m[1]),
      minor: Number(m[2] || 0),
      rank: GPT_CHAT_VARIANT_RANK[variant] ?? 3,
      dated: /\d/.test(suffix.slice(variant.length)),
    })
  }
  if (!candidates.length) return null
  candidates.sort(sortVersionedDesc)
  return candidates[0].id
}

/** 挑最新的 GPT 生图模型（如 gpt-image-2.6-sunburst；跳过 -c 分组变体） */
function pickLatestGptImage(list: string[]): string | null {
  const candidates: ParsedModel[] = []
  for (const id of list) {
    const m = /^gpt[-_.]?image[-_.]?(\d+)(?:\.(\d+))?(?:[-_.](.+))?$/i.exec(id)
    if (!m) continue
    if (/[-_.]c$/i.test(id)) continue
    const suffix = (m[3] || '').toLowerCase()
    if (/edit|inpaint|outpaint|upscale/.test(suffix)) continue
    const variant = suffix.split(/[-_.]/)[0] || ''
    candidates.push({
      id,
      major: Number(m[1]),
      minor: Number(m[2] || 0),
      rank: GPT_IMAGE_VARIANT_RANK[variant] ?? 2,
      dated: /\d/.test(suffix.slice(variant.length)),
    })
  }
  if (!candidates.length) return null
  candidates.sort(sortVersionedDesc)
  return candidates[0].id
}

function matchTierText(tier: ModelTier, list: string[]): string | null {
  if (tier === 'quality') return pickLatestGptChat(list)
  const patterns =
    tier === 'economy'
      ? [/^deepseek[-_.]?v4\.1[-_.]?flash$/i, /^deepseek[-_.]?v4\.1[-_.]?flash/i, /^deepseek.*flash/i]
      : [/^deepseek[-_.]?v4[-_.]?pro$/i, /^deepseek[-_.]?v4[-_.]?pro/i]
  for (const re of patterns) {
    const hit = list.find(id => re.test(id))
    if (hit) return hit
  }
  return null
}

function matchTierImage(tier: ModelTier, list: string[]): string | null {
  if (tier === 'quality') return pickLatestGptImage(list)
  const patterns = [
    /^doubao[-_.]?seedream[-_.]?5[-_.]?5$/i,
    /seedream[-_.]?5[-_.]?5/i,
    /seedream[-_.]?5/i,
    /seedream[-_.]?4/i,
  ]
  for (const re of patterns) {
    const hit = list.find(id => re.test(id) && !/[-_.]c$/i.test(id))
    if (hit) return hit
  }
  return null
}

/**
 * 档位默认模型
 *
 * 有模型库时从在架列表里按档位口径挑最新；模型库为空或没有匹配项时回退核定 ID。
 * 不做「随便挑一个」的兜底：模型库过期（例如还是半年前的列表）时宁可用核定 ID，
 * 也不能把「高质量」悄悄降成 gpt-4o-mini。
 */
export function pickTierModel(
  tier: ModelTier | undefined,
  kind: TierModelKind,
  catalog?: ModelCatalogLite | ModelCatalog | null
): string {
  const normalized = normalizeTier(tier)
  const fallback = TIER_MODEL_DEFAULTS[normalized][kind]
  const list = (kind === 'image' ? catalog?.image : catalog?.chat) || []
  if (!Array.isArray(list) || !list.length) return fallback
  return (kind === 'image' ? matchTierImage(normalized, list) : matchTierText(normalized, list)) || fallback
}

export interface ResolveModelInput {
  taskType: string
  tier?: ModelTier
  /** 远程配置覆盖的默认模型表（缺的字段回退档位默认） */
  defaults?: Partial<AIDefaultModels> | null
  /** 用户高级里选定的模型，优先级最高 */
  override?: string
  /** 最近一次拉取到的模型库（按分发好的 chat / image 两组） */
  catalog?: ModelCatalogLite | null
}

export function resolveModel(input: ResolveModelInput): string {
  const override = (input.override || '').trim()
  if (override) return override
  const tier = normalizeTier(input.tier)
  const defaults = input.defaults || null
  const complexity = complexityOfTask(input.taskType)

  if (complexity === 'embedding') {
    return (defaults?.embedding || '').trim() || EMBEDDING_MODEL
  }
  if (complexity === 'image') {
    return (defaults?.image || '').trim() || pickTierModel(tier, 'image', input.catalog)
  }

  // 兼容老的远程默认：按 applyTier 后的复杂度档覆盖（light / standard / deep）
  const effective = applyTier(complexity, tier)
  const remote = (defaults?.[effective] || '').trim()
  if (remote) return remote
  return pickTierModel(tier, 'text', input.catalog)
}

/** 当前档位下，各复杂度对应的模型（用于设置页展示，不触发任何请求） */
export function describeRouting(
  tier: ModelTier = 'balanced',
  defaults?: Partial<AIDefaultModels> | null,
  catalog?: ModelCatalogLite | null
): Record<TaskComplexity, string> {
  const normalized = normalizeTier(tier)
  const out = {} as Record<TaskComplexity, string>
  for (const base of ['light', 'standard', 'deep'] as const) {
    const effective = applyTier(base, normalized)
    out[base] = (defaults?.[effective] || '').trim() || pickTierModel(normalized, 'text', catalog)
  }
  out.image = (defaults?.image || '').trim() || pickTierModel(normalized, 'image', catalog)
  out.embedding = (defaults?.embedding || '').trim() || EMBEDDING_MODEL
  return out
}

/** 档位一句话说明（设置页按钮 / 提示文案共用） */
export function describeTier(tier: ModelTier, catalog?: ModelCatalogLite | null): { label: string; text: string; image: string } {
  const normalized = normalizeTier(tier)
  const labels: Record<ModelTier, string> = { economy: '省算力', balanced: '均衡（推荐）', quality: '高质量' }
  return {
    label: labels[normalized],
    text: pickTierModel(normalized, 'text', catalog),
    image: pickTierModel(normalized, 'image', catalog),
  }
}
