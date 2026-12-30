/**
 * 经验库与策略版本（M6 RSI L3）
 *
 * - 周复盘发现写入 playbookItems（status:'candidate'，不直接注入生成）；
 * - 候选策略进入 policyVersions（candidate），用户可在设置里晋级 / 启用 / 回滚 / 关闭注入 / 重置；
 * - 只有 status:'active' 的条目与策略规则会被检索注入提示词。
 */
import {
  buildGrowthReport,
  buildPolicyRulesFromItems,
  checkGuardrails,
  decidePromotion,
  mergeActivePolicyRules,
  rewardScore,
  type PlaybookItem,
  type PlaybookKind,
  type PolicyVersion,
  type PromotionDecision,
} from '@ugaeo/core'
import { dbClear, dbGetAll, dbPut, serialWrite } from '../db/db'
import { listProjects } from '../db/projects'
import { listSnapshots } from '../db/metrics'
import { listLeads } from '../db/leads'
import { listJobs } from '../db/jobs'

export const PLAYBOOK_ENABLED_KEY = 'ugaeoPlaybookEnabled'

function newId(prefix: string): string {
  const anyCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  return `${prefix}-${anyCrypto?.randomUUID ? anyCrypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`}`
}

export async function isPlaybookEnabled(): Promise<boolean> {
  try {
    const stored = await chrome.storage.local.get(PLAYBOOK_ENABLED_KEY)
    return stored[PLAYBOOK_ENABLED_KEY] !== false
  } catch {
    return true
  }
}

export async function setPlaybookEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [PLAYBOOK_ENABLED_KEY]: enabled })
}

export async function listPlaybookItems(): Promise<PlaybookItem[]> {
  const all = await dbGetAll<PlaybookItem>('playbookItems')
  return all.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function listPolicies(): Promise<PolicyVersion[]> {
  const all = await dbGetAll<PolicyVersion>('policyVersions')
  return all.sort((a, b) => b.createdAt - a.createdAt)
}

const PLATFORM_HINTS: Array<[string, string]> = [
  ['知乎', 'zhihu'],
  ['小红书', 'xiaohongshu'],
  ['公众号', 'weixin'],
  ['微信', 'weixin'],
  ['头条', 'toutiao'],
  ['百家号', 'baijiahao'],
  ['抖音', 'douyin'],
  ['微博', 'weibo'],
  ['掘金', 'juejin'],
  ['CSDN', 'csdn'],
]

export function guessPlatform(text: string): string | undefined {
  const hit = PLATFORM_HINTS.find(([keyword]) => text.includes(keyword))
  return hit?.[1]
}

/** 把周复盘的发现写成候选经验条目（同文案不重复；上限 200 条） */
export async function saveCandidateFindings(findings: string[], now = Date.now()): Promise<PlaybookItem[]> {
  const clean = findings.map(text => (text || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 6)
  if (!clean.length) return []
  const existing = await listPlaybookItems()
  const existingTexts = new Set(existing.map(item => item.text))
  const created: PlaybookItem[] = []
  for (const text of clean) {
    if (existingTexts.has(text)) continue
    const id = newId('pb')
    const platform = guessPlatform(text)
    const kind: PlaybookKind = platform ? 'platform' : 'expression'
    const item: PlaybookItem = {
      id,
      kind,
      ...(platform ? { platform } : {}),
      text: text.slice(0, 200),
      status: 'candidate',
      version: 1,
      evidence: { uses: 0, wins: 0, score: 0, sampleSize: 0 },
      createdAt: now,
      updatedAt: now,
    }
    existingTexts.add(text)
    created.push(item)
  }
  if (created.length) {
    await serialWrite(async () => {
      for (const item of created) await dbPut('playbookItems', item)
    })
    // 上限 200：超过就删最旧的候选
    const all = await listPlaybookItems()
    if (all.length > 200) {
      const overflow = all.slice(200)
      await serialWrite(async () => {
        for (const item of overflow) await dbPut('playbookItems', { ...item, status: 'retired', updatedAt: now })
      })
    }
  }
  return created
}

export interface CurrentPerformance {
  reward: number
  publishedCount: number
  qualifiedLeads: number
  successRate: number
  costPerQualifiedLead: number | null
}

/** 当前整体表现（奖励函数 + 护栏输入），用于策略候选的证据字段 */
export async function evaluateCurrentPerformance(now = Date.now()): Promise<CurrentPerformance> {
  const [projects, snapshots, leads, jobs] = await Promise.all([listProjects(), listSnapshots(), listLeads(), listJobs()])
  const report = buildGrowthReport({ projects, snapshots, leads, jobs, usage: [], now })
  let success = 0
  let total = 0
  for (const job of jobs) {
    for (const result of job.results || []) {
      total += 1
      if (result.success) success += 1
    }
  }
  const successRate = total ? success / total : 1
  const publishedCount = projects.filter(p => ['published', 'partial', 'reviewed'].includes(p.status)).length
  const reward = rewardScore({
    qualifiedLeads: report.kpi.qualified,
    wonDeals: report.kpi.won,
    inquiries: report.kpi.leads,
    interactions: report.kpi.interactions,
    publishSuccess: success,
    publishFailures: total - success,
  })
  return {
    reward,
    publishedCount,
    qualifiedLeads: report.kpi.qualified,
    successRate,
    costPerQualifiedLead: report.kpi.costPerQualifiedLead,
  }
}

/** 由候选经验生成候选策略（规则总长 ≤600 字，不直接注入） */
export async function createCandidatePolicyFromItems(items: PlaybookItem[], note?: string, now = Date.now()): Promise<PolicyVersion | null> {
  const rules = buildPolicyRulesFromItems(items.filter(item => item.status !== 'retired'))
  if (!rules.length) return null
  const perf = await evaluateCurrentPerformance(now)
  const policy: PolicyVersion = {
    id: newId('policy'),
    scope: 'global',
    status: 'candidate',
    rules,
    source: 'review',
    evidence: {
      sampleSize: perf.publishedCount,
      baselineScore: perf.reward,
      candidateScore: perf.reward,
      ...(note ? { note } : {}),
    },
    createdAt: now,
  }
  await serialWrite(() => dbPut('policyVersions', policy))
  return policy
}

/** 晋级 / 启用 / 回滚到某个策略版本：同 scope 其它 active 退休，本版 active */
export async function activatePolicy(id: string, now = Date.now()): Promise<PolicyVersion | null> {
  const all = await listPolicies()
  const target = all.find(policy => policy.id === id)
  if (!target) return null
  const updated: PolicyVersion = { ...target, status: 'active', promotedAt: now }
  await serialWrite(async () => {
    for (const policy of all) {
      if (policy.id === id) continue
      if (policy.status === 'active' && policy.scope === target.scope && policy.target === target.target) {
        await dbPut('policyVersions', { ...policy, status: 'retired' })
      }
    }
    await dbPut('policyVersions', updated)
  })
  return updated
}

export async function retirePolicy(id: string): Promise<void> {
  const all = await listPolicies()
  const target = all.find(policy => policy.id === id)
  if (!target) return
  await serialWrite(() => dbPut('policyVersions', { ...target, status: 'retired' }))
}

export async function setPlaybookItemStatus(id: string, status: PlaybookItem['status'], now = Date.now()): Promise<void> {
  const all = await listPlaybookItems()
  const target = all.find(item => item.id === id)
  if (!target) return
  await serialWrite(() => dbPut('playbookItems', { ...target, status, updatedAt: now }))
}

/** 晋级前评估：候选相对当前 active 是否达标（仅作提示，手动晋级由用户确认） */
export async function evaluatePromotion(policyId: string): Promise<PromotionDecision | null> {
  const all = await listPolicies()
  const candidate = all.find(policy => policy.id === policyId)
  if (!candidate) return null
  const active = all.find(
    policy => policy.status === 'active' && policy.scope === candidate.scope && policy.target === candidate.target
  )
  const perf = await evaluateCurrentPerformance()
  const guard = checkGuardrails({
    publishSuccessRate: perf.successRate,
    costPerQualifiedLead: perf.costPerQualifiedLead,
    baselineCostPerQualifiedLead: null,
  })
  return decidePromotion({
    candidate: {
      score: candidate.evidence.candidateScore || 0,
      publishedCount: perf.publishedCount,
      qualifiedLeads: perf.qualifiedLeads,
      guardrailsOk: guard.ok,
    },
    active: active ? { score: active.evidence.candidateScore || active.evidence.baselineScore || 0 } : null,
  })
}

/** 取当前应注入提示词的经验与策略规则（仅 active；可整体关闭） */
export async function getInjectionRules(platform?: string): Promise<{ items: Array<{ id: string; kind: string; text: string; platform?: string }>; policyRules: string[] }> {
  if (!(await isPlaybookEnabled())) return { items: [], policyRules: [] }
  const [items, policies] = await Promise.all([listPlaybookItems(), listPolicies()])
  const activeItems = items
    .filter(item => item.status === 'active' && (!platform || !item.platform || item.platform === platform))
    .slice(0, 6)
    .map(item => ({ id: item.id, kind: item.kind, text: item.text, ...(item.platform ? { platform: item.platform } : {}) }))
  return { items: activeItems, policyRules: mergeActivePolicyRules(policies, platform) }
}

/** 重置经验库：清空经验条目与策略版本 */
export async function resetPlaybook(): Promise<void> {
  await serialWrite(async () => {
    await dbClear('playbookItems')
    await dbClear('policyVersions')
  })
}
