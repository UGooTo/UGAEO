/**
 * 潜力自检（v5.2）——发布前的选题 / 标题 / 结构体检
 *
 * 定位：帮用户改得更好，不承诺流量。主界面只给「高 / 中 / 低 + 一句结论 + 最多 3 条建议」，
 * 分数与五维明细折叠在「看评分细节」里；每一条扣分都能对应到一条可执行的改法。
 *
 * 五维权重（先跑通再调，见 docs/补充开发方案-v5-爆款图文与热点雷达.md §5.4）：
 * 热点势能 25 / 平台契合 20 / 标题力 20 / 内容结构 20 / 账号历史 15。
 * 纯函数：同输入同输出，零 AI 调用、零算力。
 */
import type { HotContext } from '../hot/types'
import type { PotentialLevel } from '../topics/types'
import {
  CLICKBAIT_WORDS,
  CTA_PATTERN,
  EVIDENCE_PATTERN,
  FAQ_PATTERN,
  VIRAL_PLATFORM_PROFILES,
  platformDisplayName,
} from './rules'

export const POTENTIAL_WEIGHTS = {
  hot: 25,
  platform: 20,
  title: 20,
  structure: 20,
  history: 15,
} as const

export type PotentialDimension = keyof typeof POTENTIAL_WEIGHTS

export const POTENTIAL_DIMENSION_LABEL: Record<PotentialDimension, string> = {
  hot: '热点势能',
  platform: '平台契合',
  title: '标题力',
  structure: '内容结构',
  history: '账号历史',
}

export interface PotentialHistoryItem {
  /** 发布 / 快照所在平台 id */
  platform?: string
  title?: string
  tags?: string[]
  views?: number
  interactions?: number
  leads?: number
  templateId?: string
}

export interface PotentialInput {
  title: string
  /** 目标平台 id（zhihu / weixin / xiaohongshu ...） */
  platform?: string
  hot?: HotContext | null
  templateId?: string
  templateName?: string
  markdown?: string
  /** 只有大纲、还没成稿时传入（章节标题） */
  outline?: string[]
  tags?: string[]
  history?: PotentialHistoryItem[]
  now?: number
}

export type PotentialAction = 'rewrite-title' | 'switch-platform' | 'add-hot' | 'use-template'

export interface PotentialSuggestion {
  text: string
  action?: PotentialAction
}

export interface PotentialCheck {
  level: PotentialLevel
  /** 0–100，仅供展开与校准 */
  score: number
  /** 一句结论（主界面第一行） */
  summary: string
  dimensions: Record<PotentialDimension, number>
  /** 命中理由（正向，最多 4 条） */
  reasons: string[]
  /** 改法（最多 3 条） */
  suggestions: PotentialSuggestion[]
  checkedAt: number
}

export interface TitleStrength {
  /** 0–100（由 20 分制线性放大，供标题候选比较） */
  score: number
  /** 标题力维度原始分（0–20） */
  raw: number
  hits: string[]
  warnings: string[]
  suggestions: string[]
}

export function levelOfScore(score: number): PotentialLevel {
  if (score >= 80) return 'high'
  if (score >= 60) return 'medium'
  return 'low'
}

export const POTENTIAL_LEVEL_LABEL: Record<PotentialLevel, string> = {
  high: '高',
  medium: '中',
  low: '低',
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** 提取关键词单元：连续汉字取 2-gram，英文/数字取词（长度 ≥ 2） */
export function keywordsOf(text: string): string[] {
  const clean = (text || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ' ').trim()
  if (!clean) return []
  const units = new Set<string>()
  for (const token of clean.split(' ')) {
    for (const match of token.matchAll(/[a-z0-9]{2,}/g)) units.add(match[0])
    for (const match of token.matchAll(/[\u4e00-\u9fa5]{2,}/g)) {
      const segment = match[0]
      for (let i = 0; i < segment.length - 1; i += 1) units.add(segment.slice(i, i + 2))
    }
  }
  return [...units]
}

/** a 的关键词有多大比例出现在 b 里（0–1） */
function keywordCoverage(a: string, b: string): number {
  const left = keywordsOf(a)
  const right = new Set(keywordsOf(b))
  if (!left.length || !right.size) return 0
  return left.filter(unit => right.has(unit)).length / left.length
}

function countChineseCharacters(markdown: string): number {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[^\u4e00-\u9fa5]/g, '').length
}

function longestParagraph(markdown: string): number {
  const paragraphs = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\n\s*\n/)
    .map(p => p.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/^\s*#{1,6}\s+/gm, '').trim())
    .filter(p => p && !p.startsWith('>'))
  return paragraphs.reduce((max, p) => Math.max(max, p.replace(/\s/g, '').length), 0)
}

// ── 标题力（20）─────────────────────────────────────────────────

/**
 * 标题力规则：基础分 + 6 类正向信号 - 标题党扣分。
 * 单独导出给「标题候选」比较用（score 为 0–100）。
 */
export function evaluateTitle(title: string): TitleStrength {
  const text = (title || '').trim()
  const hits: string[] = []
  const warnings: string[] = []
  const suggestions: string[] = []
  if (!text) {
    return { raw: 0, score: 0, hits, warnings: ['还没有标题'], suggestions: ['先写一个带具体结果或数字的标题'] }
  }

  let raw = 5
  const length = text.replace(/\s/g, '').length
  if (length >= 14 && length <= 30) {
    raw += 4
    hits.push(`标题 ${length} 字，长度适中`)
  } else if (length >= 10 && length <= 34) {
    raw += 2
  } else {
    raw -= 1
    suggestions.push(`标题 ${length} 字，建议压到 14–28 字，手机上一行能读完`)
  }

  if (/\d|[一二三四五六七八九十百千万]+[个条步种招天年月倍成%]/.test(text)) {
    raw += 3
    hits.push('有具体数字，预期更明确')
  }
  if (/反而|竟然|其实|不是|别再|越.+越|错了|误区|真相|没想到|冷知识|为什么.+还/.test(text)) {
    raw += 3
    hits.push('有反常识 / 对比，容易引发点击')
  }
  if (/做到|学会|提升|增长|翻倍|省下|省了|多赚|获客|询盘|成交|涨粉|从.+到|少走|搞定|解决/.test(text)) {
    raw += 3
    hits.push('有结果承诺，读者知道能得到什么')
  }
  if (/踩坑|避坑|卡住|失败|痛点|焦虑|难题|问题|不懂|别再|怎么办/.test(text)) {
    raw += 2
    hits.push('点到了读者的具体痛点')
  }
  if (/20\d{2}|最新|今天|刚刚|本周|本月|今年|最近/.test(text)) {
    raw += 2
    hits.push('有时效词，适合热点 / 节点')
  }
  if (/[?？]|为什么|凭什么|到底|究竟|哪个/.test(text)) {
    raw += 1
  }
  if (/职场|打工人|老板|学生|新人|宝妈|运营|销售|创业者|中小企业|商家|客户|员工|团队|外贸|门店|个人/.test(text)) {
    raw += 2
    hits.push('点明了目标人群')
  }
  if (/亲测|实测|复盘|亲历/.test(text)) {
    raw += 1
  }

  const clickbait = CLICKBAIT_WORDS.filter(word => text.includes(word))
  if (clickbait.length) {
    raw -= 4 * clickbait.length
    warnings.push(`出现标题党词「${clickbait[0]}」，伤信任也会被平台降权`)
    suggestions.push('去掉「震惊 / 必看」这类标题党词，换成具体结果或数字')
  }
  if ((text.match(/[!！]/g) || []).length >= 2) {
    raw -= 1
    warnings.push('感叹号偏多')
  }
  if (/^(关于|浅谈|试论|论)/.test(text)) {
    raw -= 1
    suggestions.push('去掉「关于 / 浅谈」这类开头，直接给结论或冲突')
  }
  if (/^\s*【|】\s*$/.test(text)) {
    raw -= 1
  }

  raw = clamp(Math.round(raw), 0, POTENTIAL_WEIGHTS.title)
  if (raw < 12 && !suggestions.length) {
    suggestions.push('标题再加一个具体结果或数字，例如「3 个方法把询盘从 3 条做到 18 条」')
  }
  return { raw, score: Math.round((raw / POTENTIAL_WEIGHTS.title) * 100), hits, warnings, suggestions }
}

/** 给「标题候选」用：0–100 的标题力分 + 命中 / 提醒 */
export function scoreTitleStrength(title: string): TitleStrength {
  return evaluateTitle(title)
}

// ── 平台契合（20）───────────────────────────────────────────────

interface DimensionEval {
  score: number
  hits: string[]
  suggestions: PotentialSuggestion[]
}

function evaluatePlatform(title: string, platform?: string): DimensionEval {
  const max = POTENTIAL_WEIGHTS.platform
  const hits: string[] = []
  const suggestions: PotentialSuggestion[] = []
  if (!platform) {
    return { score: 12, hits: [], suggestions: [] }
  }
  const profile = VIRAL_PLATFORM_PROFILES[platform]
  if (!profile) {
    return { score: 12, hits: [], suggestions: [] }
  }
  let score = 10
  if (profile.prefer.test(title)) {
    score += 5
    hits.push(`标题契合${profile.name}的偏好词`)
  } else {
    suggestions.push({
      text: `${profile.name}更认「${profile.hint.split('；')[0].slice(0, 18)}」这类表达，标题可以带上平台偏好的具体词`,
      action: 'rewrite-title',
    })
  }
  const length = title.replace(/\s/g, '').length
  const [min, maxLen] = profile.titleRange
  if (length >= min && length <= maxLen) {
    score += 5
  } else if (length >= min - 4 && length <= maxLen + 4) {
    score += 2
    suggestions.push({
      text: `${profile.name}标题${min}–${maxLen} 字最舒服，当前 ${length} 字，再收一收`,
      action: 'rewrite-title',
    })
  } else {
    suggestions.push({
      text: `${profile.name}标题建议 ${min}–${maxLen} 字，当前 ${length} 字`,
      action: 'rewrite-title',
    })
  }
  return { score: clamp(score, 0, max), hits, suggestions }
}

// ── 热点势能（25）───────────────────────────────────────────────

function evaluateHot(title: string, platform: string | undefined, hot: HotContext | null | undefined, now: number): DimensionEval {
  const max = POTENTIAL_WEIGHTS.hot
  const hits: string[] = []
  const suggestions: PotentialSuggestion[] = []
  if (!hot) {
    // 没借势热点是常态，给一个中性基准分，避免「不追热点就低分」
    return {
      score: 8,
      hits: [],
      suggestions: [],
    }
  }

  const ageHours = Math.max(0, (now - (hot.fetchedAt || now)) / 3_600_000)
  const freshness = clamp(1 - ageHours / 24, 0, 1)
  const rankScore = clamp(1 - (Math.max(1, hot.rank) - 1) / 24, 0, 1)
  const normalizedTitle = title.trim()
  let keyword = 0
  if (normalizedTitle && hot.title) {
    if (normalizedTitle.includes(hot.title) || hot.title.includes(normalizedTitle)) keyword = 1
    else keyword = clamp(keywordCoverage(normalizedTitle, hot.title) / 0.35, 0, 1)
  }
  const samePlatform = !!platform && platform === hot.platform
  const platformFactor = !platform ? 0.85 : samePlatform ? 1 : 0.65
  const raw = (0.4 * rankScore + 0.25 * freshness + 0.35 * keyword) * platformFactor
  const score = clamp(Math.round(max * raw), 0, max)

  const hotName = platformDisplayName(hot.platform) || hot.platform
  if (keyword >= 0.5) {
    hits.push(`借势${hotName}热榜第 ${hot.rank} 位，话题关联度高`)
  } else if (keyword < 0.15) {
    suggestions.push({
      text: `标题和「${hot.title.slice(0, 16)}」关联偏弱，借势要自然，或者换一个更贴热点的切入角度`,
      action: 'rewrite-title',
    })
  } else {
    hits.push(`结合了${hotName}热榜第 ${hot.rank} 位的话题`)
  }
  if (ageHours > 12) {
    suggestions.push({
      text: `热点已过去约 ${Math.round(ageHours)} 小时，时效在下降，尽快发布或换个更新的话题`,
      action: 'add-hot',
    })
  }
  if (!samePlatform && platform) {
    suggestions.push({
      text: `热点来自${hotName}，你的目标平台是${platformDisplayName(platform)}，跨平台借势要换成本平台读者熟悉的说法`,
      action: 'switch-platform',
    })
  }
  return { score, hits, suggestions }
}

// ── 内容结构（20）───────────────────────────────────────────────

function evaluateStructure(
  markdown: string | undefined,
  outline: string[] | undefined,
  templateId: string | undefined,
  templateName: string | undefined
): DimensionEval {
  const max = POTENTIAL_WEIGHTS.structure
  const hits: string[] = []
  const suggestions: PotentialSuggestion[] = []
  const body = (markdown || '').trim()
  const hasTemplate = !!templateId
  const templateLabel = templateName ? `模板「${templateName}」` : '写作模板'

  if (!body) {
    if (outline && outline.length) {
      let score = 8
      if (outline.length >= 3 && outline.length <= 6) {
        score += 4
        hits.push(`大纲 ${outline.length} 节，结构清楚`)
      } else {
        score += 1
        suggestions.push({ text: '大纲建议 3–6 节，每节只讲一个结论', action: 'use-template' })
      }
      const outlineText = outline.join('\n')
      if (CTA_PATTERN.test(outlineText)) {
        score += 3
        hits.push('大纲里有结尾行动引导')
      }
      if (FAQ_PATTERN.test(outlineText)) {
        score += 2
        hits.push('包含常见问题，便于 AI 搜索摘录')
      }
      if (hasTemplate) score += 3
      return { score: clamp(score, 0, max), hits, suggestions }
    }
    if (hasTemplate) {
      hits.push(`已套用${templateLabel}`)
      return { score: 11, hits, suggestions }
    }
    suggestions.push({ text: '套用一个结构模板（清单体 / 教程体 / 观点体），比自由发挥更稳', action: 'use-template' })
    return { score: 6, hits, suggestions }
  }

  let score = 6
  const sections = (body.match(/^\s*##\s+\S+/gm) || []).length
  if (sections >= 3 && sections <= 6) {
    score += 4
    hits.push(`${sections} 个小节，层次清楚`)
  } else if (sections >= 1 && sections <= 9) {
    score += 2
  } else {
    suggestions.push({ text: '用 ## 分成 3–5 节，每节只讲一个结论，读者和 AI 都更好扫读', action: 'use-template' })
  }

  const words = countChineseCharacters(body)
  if (words >= 800 && words <= 3500) {
    score += 3
  } else if (words >= 400 && words <= 5000) {
    score += 1
  } else if (words < 400) {
    suggestions.push({ text: `正文只有 ${words} 字，偏短，至少展开到 800 字再发布`, action: 'use-template' })
  }

  if (/^\s*(?:[-*•]|\d+[.、)])\s+\S/m.test(body)) {
    score += 2
    hits.push('用了列表 / 清单，信息密度高')
  }
  if (EVIDENCE_PATTERN.test(body)) {
    score += 2
    hits.push('有案例或实测细节，可信度更好')
  }
  if (FAQ_PATTERN.test(body)) {
    score += 1
    hits.push('包含常见问题')
  }
  if (CTA_PATTERN.test(body.slice(-300))) {
    score += 2
    hits.push('结尾有行动引导')
  }
  if (/[?？]|你|当你|晚上|早上|上周|昨天/.test(body.slice(0, 160))) {
    score += 1
  }
  if (hasTemplate) score += 1

  if (longestParagraph(body) > 160) {
    suggestions.push({ text: '有一段超过 160 字，手机上一屏放不下，拆成 2–3 段更易读', action: 'use-template' })
  }
  return { score: clamp(score, 0, max), hits, suggestions }
}

// ── 账号历史（15）───────────────────────────────────────────────

function evaluateHistory(
  title: string,
  tags: string[] | undefined,
  platform: string | undefined,
  history: PotentialHistoryItem[],
  templateId?: string
): DimensionEval {
  const max = POTENTIAL_WEIGHTS.history
  const hits: string[] = []
  if (!history.length) return { score: 0, hits, suggestions: [] }

  const same = platform ? history.filter(item => item.platform === platform) : history
  if (!same.length) return { score: 0, hits, suggestions: [] }

  const count = same.length
  const withViews = same.filter(item => typeof item.views === 'number')
  const hasLeads = same.some(item => (item.leads || 0) > 0)

  let overlap = 0
  if (withViews.length) {
    const sorted = [...withViews].sort((a, b) => (b.views || 0) - (a.views || 0))
    const topCount = Math.max(1, Math.ceil(sorted.length * 0.3))
    const highText = sorted
      .slice(0, topCount)
      .map(item => `${item.title || ''} ${(item.tags || []).join(' ')}`)
      .join(' ')
    const current = `${title} ${(tags || []).join(' ')}`.trim()
    overlap = clamp(keywordCoverage(current, highText) / 0.25, 0, 1)
  }

  let raw = 0.25 + 0.35 * Math.min(1, count / 8) + (hasLeads ? 0.25 : 0) + 0.15 * overlap
  const platformName = platformDisplayName(platform) || '该平台'
  if (hasLeads) hits.push(`${platformName}历史内容已经带来过线索`)
  if (overlap >= 0.5) hits.push('选题方向和你的历史高表现内容重合')
  if (templateId) {
    const sameTemplate = same.filter(item => item.templateId === templateId && typeof item.views === 'number')
    if (sameTemplate.length) {
      const templateAvg = sameTemplate.reduce((sum, item) => sum + (item.views || 0), 0) / sameTemplate.length
      hits.push(`${platformName}用过同模板 ${sameTemplate.length} 次，平均阅读 ${Math.round(templateAvg)}`)
    }
  }
  raw = clamp(raw, 0, 1)
  return { score: clamp(Math.round(max * raw), 0, max), hits, suggestions: [] }
}

// ── 汇总 ────────────────────────────────────────────────────────

export function checkPotential(input: PotentialInput): PotentialCheck {
  const now = input.now ?? Date.now()
  const title = (input.title || '').trim()
  const titleEval = evaluateTitle(title)
  const platformEval = evaluatePlatform(title, input.platform)
  const hotEval = evaluateHot(title, input.platform, input.hot, now)
  const structureEval = evaluateStructure(input.markdown, input.outline, input.templateId, input.templateName)
  const historyEval = evaluateHistory(title, input.tags, input.platform, input.history || [], input.templateId)

  const dimensions: Record<PotentialDimension, number> = {
    hot: hotEval.score,
    platform: platformEval.score,
    title: titleEval.raw,
    structure: structureEval.score,
    history: historyEval.score,
  }
  const score = clamp(
    Math.round(dimensions.hot + dimensions.platform + dimensions.title + dimensions.structure + dimensions.history),
    0,
    100
  )
  const level = levelOfScore(score)

  // 理由按维度轮流取（而不是被标题的 3 条命中占满），让用户看到各维度的亮点
  const reasonBuckets = [titleEval.hits, structureEval.hits, historyEval.hits, hotEval.hits, platformEval.hits]
  const reasons: string[] = []
  const seenReasons = new Set<string>()
  for (let round = 0; round < 2 && reasons.length < 4; round += 1) {
    for (const bucket of reasonBuckets) {
      const hit = bucket[round]
      if (!hit || seenReasons.has(hit) || reasons.length >= 4) continue
      seenReasons.add(hit)
      reasons.push(hit)
    }
  }

  const collected: PotentialSuggestion[] = [
    ...titleEval.suggestions.map(text => ({ text, action: 'rewrite-title' as const })),
    ...structureEval.suggestions,
    ...platformEval.suggestions,
    ...hotEval.suggestions,
  ]
  if (!input.platform) {
    collected.push({ text: '选一个目标平台，标题与结构会按该平台的偏好来体检', action: 'switch-platform' })
  }
  if (!input.hot) {
    collected.push({ text: '有合适的热点可以借势（找选题 → 热点雷达），没有也不影响发布', action: 'add-hot' })
  }
  if (!input.history?.length) {
    collected.push({ text: '暂无同平台历史数据；发布 2–3 篇并回填后，这里会参考你的账号表现', action: undefined })
  }

  const seen = new Set<string>()
  const suggestions: PotentialSuggestion[] = []
  for (const item of collected) {
    const key = item.text.trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    suggestions.push(item)
    if (suggestions.length >= 3) break
  }

  const weakest = (Object.keys(dimensions) as PotentialDimension[]).reduce((a, b) =>
    dimensions[a] <= dimensions[b] ? a : b
  )
  const summary =
    level === 'high'
      ? `底子好：${reasons[0] || '选题、标题与结构都到位'}`
      : level === 'medium'
        ? `有潜力，先补「${POTENTIAL_DIMENSION_LABEL[weakest]}」：${reasons[0] || suggestions[0]?.text || '再打磨一轮'}`
        : `先按建议改一版：当前最弱是「${POTENTIAL_DIMENSION_LABEL[weakest]}」`

  return {
    level,
    score,
    summary,
    dimensions,
    reasons,
    suggestions,
    checkedAt: now,
  }
}
