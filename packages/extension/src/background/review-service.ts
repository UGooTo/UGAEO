/**
 * 周复盘服务（M5）
 *
 * 确定性 digest → 数据没变直接返回上次复盘（省 AI 调用）→ 调一次 deep 模型 → 落 reviews。
 * 动作类型由 core 白名单校验，非法类型归为 text；这里不再直接注入任何候选策略（M6 才做晋级）。
 */
import { buildReviewDigest, type Review, type ReviewAction } from '@ugaeo/core'
import type { WeeklyReviewParsed } from '@ugaeo/core'
import { listProjects } from '../lib/db/projects'
import { listSnapshots } from '../lib/db/metrics'
import { listLeads } from '../lib/db/leads'
import { listJobs } from '../lib/db/jobs'
import { listReviews, saveReview } from '../lib/db/reviews'
import { runAITask } from './ai-service'
import { createCandidatePolicyFromItems, saveCandidateFindings } from '../lib/rsi/service'

export interface GenerateReviewOptions {
  force?: boolean
  now?: number
}

export interface GenerateReviewResult {
  ok: boolean
  cached?: boolean
  review?: Review
  error?: string
}

export async function generateWeeklyReview(options: GenerateReviewOptions = {}): Promise<GenerateReviewResult> {
  const now = options.now ?? Date.now()
  const [projects, snapshots, leads, jobs, reviews] = await Promise.all([
    listProjects(),
    listSnapshots(),
    listLeads(),
    listJobs(),
    listReviews(),
  ])
  const last = reviews[0] || null
  const periodStart = now - 7 * 86400000
  const { digest, hash, text } = buildReviewDigest({
    projects,
    snapshots,
    leads,
    jobs,
    periodStart,
    periodEnd: now,
    previousActions: (last?.actions || []).map(a => ({ title: a.title, done: a.done === true })),
  })

  // 数据没变且已有复盘：直接用缓存，不重复花算力
  if (!options.force && last && last.digestHash === hash) {
    return { ok: true, cached: true, review: last }
  }

  const response = await runAITask({ type: 'weeklyReview', digest: text })
  if (!response.ok || !response.data) {
    return { ok: false, error: response.error || 'AI 复盘失败，请检查官方鱼骨API 的 Key 是否可用' }
  }
  const parsed = response.data as WeeklyReviewParsed
  const id = `review-${now}-${Math.random().toString(36).slice(2, 6)}`
  const actions: ReviewAction[] = parsed.actions.map((action, index) => ({
    id: `${id}-a${index}`,
    type: action.type,
    title: action.title,
    reason: action.reason,
    ...(action.projectId ? { projectId: action.projectId } : {}),
    ...(action.platform ? { platform: action.platform } : {}),
  }))
  const review: Review = {
    id,
    createdAt: now,
    periodStart,
    periodEnd: now,
    contentIds: digest.top.map(item => item.projectId),
    kpi: { ...digest.kpi },
    digestHash: hash,
    digest,
    aiSummary: parsed.summary,
    findings: parsed.findings,
    actions,
  }
  await saveReview(review)

  // RSI L3：关键发现先落成候选经验 + 候选策略（status:'candidate'，不会直接注入生成）
  try {
    const items = await saveCandidateFindings(parsed.findings, now)
    if (items.length) {
      await createCandidatePolicyFromItems(items, `来自 ${new Date(now).toLocaleDateString('zh-CN')} 周复盘`, now)
    }
  } catch {
    // 候选写入失败不影响复盘本身
  }
  return { ok: true, review }
}
