/**
 * 项目级发布服务（M4）
 *
 * 内容工作台与 /publish 都走这里：一条 CHANNEL 消息把文章交给后台同步服务，
 * 结果落 publishJobs、更新项目状态、登记归因码，形成「内容 → 发布 → 归因」的闭环。
 */
import {
  buildTrackingCode,
  deriveStatusFromJob,
  projectContentHash,
  type ContentProject,
  type ContentStatus,
  type PlatformVariant,
  type PublishJob,
  type SyncResult,
} from '@ugaeo/core'
import { planPublishBriefs } from '../publish-brief'
import { planTitleAdaptation } from '../title-strategy'
import type { Article } from '@ugaeo/core'
import { buildArticleFromProject } from './article-builder'
import { saveProject } from './project-service'
import { saveJob } from '../db/jobs'
import { saveTouch } from '../db/metrics'
import { buildDraftOnlyMap } from '../../console/lib/publish-flow'

export interface PublishProjectInput {
  project: ContentProject
  platformIds: string[]
  mode: 'draft' | 'publish'
  /** 平台 id → 名称（发布模式用于 AI 生成平台专属标题/摘要/标签） */
  platforms?: Array<{ id: string; name: string }>
  syncId?: string
  now?: number
}

export interface PublishProjectResult {
  ok: boolean
  error?: string
  job?: PublishJob
  project: ContentProject
  results: SyncResult[]
}

function newSyncId(): string {
  const anyCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  return `sync-${anyCrypto?.randomUUID ? anyCrypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`}`
}

/**
 * 发布结束后项目该落到什么状态（纯函数）
 *
 * - 草稿：有成功即 ready（草稿箱里有内容，不等于已发布）；全失败 failed
 * - 发布：全部成功且真的有公开发布 → published；成功里夹着「仅存草稿」也按 ready 处理；
 *   成功失败混合 → partial；全失败 → failed
 */
export function deriveProjectStatusAfterPublish(
  results: SyncResult[],
  mode: 'draft' | 'publish'
): ContentStatus {
  if (!results.length) return mode === 'draft' ? 'draft' : 'failed'
  const ok = results.filter(r => r.success)
  if (ok.length === 0) return 'failed'
  if (mode === 'draft') return 'ready'
  const publishedOk = ok.some(r => r.draftOnly === false)
  if (!publishedOk) return 'ready'
  return deriveStatusFromJob(results)
}

export async function publishProject(input: PublishProjectInput): Promise<PublishProjectResult> {
  const { project, platformIds, mode } = input
  const now = input.now ?? Date.now()
  const syncId = input.syncId || newSyncId()

  if (!platformIds.length) {
    return { ok: false, error: '请选择至少一个目标平台', project, results: [] }
  }
  if (project.type === 'imagetext') {
    const images = (project.master.imageText?.pages || []).map(p => p.cardImage || p.image).filter(Boolean)
    if (!images.length) {
      return { ok: false, error: '图文发布前需要先生成卡片图', project, results: [] }
    }
  }

  // 发布模式：AI 为各平台生成标题 / 摘要 / 标签并写入 variants（主稿没变则复用旧版本，不重复调 AI）
  let workingProject = project
  if (mode === 'publish' && input.platforms?.length) {
    workingProject = await enrichVariants(project, input.platforms, now).catch(() => project)
    if (workingProject !== project) await saveProject(workingProject).catch(() => undefined)
  }

  const article: Article = buildArticleFromProject(workingProject)
  const draftOnlyByPlatform = buildDraftOnlyMap(mode, platformIds)

  let results: SyncResult[] = []
  let error: string | undefined
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'SYNC_ARTICLE',
      payload: {
        article,
        platforms: platformIds,
        syncId,
        projectId: project.id,
        draftOnlyByPlatform,
        source: 'console',
      },
    })
    if (Array.isArray(response?.results)) {
      results = response.results as SyncResult[]
    } else if (response?.error) {
      error = String(response.error)
    }
  } catch (err) {
    error = (err as Error).message || '发布消息发送失败'
  }

  const jobStatus: PublishJob['status'] = results.length
    ? results.some(r => r.success)
      ? 'completed'
      : 'failed'
    : 'failed'

  const job: PublishJob = {
    id: `job-${syncId}`,
    projectId: project.id,
    syncId,
    kind: mode === 'draft' ? 'draft' : 'publish',
    platforms: platformIds,
    results,
    status: jobStatus,
    startedAt: now,
    finishedAt: now,
  }
  await saveJob(job).catch(() => undefined)

  const nextStatus = error && !results.length ? project.status : deriveProjectStatusAfterPublish(results, mode)
  const hasPublished = results.some(r => r.success && r.draftOnly === false)
  const saved = await saveProject({
    ...workingProject,
    status: nextStatus,
    ...(hasPublished ? { publishedAt: now } : {}),
    meta: {
      ...(workingProject.meta || {}),
      lastPublish: { syncId, mode, at: now, status: nextStatus },
    },
  }).catch(() => project)

  // 成功且有链接的结果登记归因码，供线索精确归因
  for (const result of results) {
    if (!result.success) continue
    const platform = result.platform
    const code = buildTrackingCode(project.id, platform)
    await saveTouch({
      id: `touch-${project.id}-${platform}`,
      projectId: project.id,
      platform,
      code,
      url: result.postUrl,
      at: now,
      source: result.draftOnly ? 'draft' : 'publish',
    }).catch(() => undefined)
  }

  return {
    ok: jobStatus === 'completed' && results.some(r => r.success),
    ...(error ? { error } : {}),
    job,
    project: saved,
    results,
  }
}


/**
 * 用 AI（或规则）补齐平台适配版本，写入 project.variants
 *
 * 主稿 hash 没变且已有标题的 variant 视为可复用，不重复请求 —— 省钱也避免
 * 同一篇每次点发布标题都在变。
 */
export async function enrichVariants(
  project: ContentProject,
  platforms: Array<{ id: string; name: string }>,
  now = Date.now()
): Promise<ContentProject> {
  const sourceHash = projectContentHash(project)
  const pending = platforms.filter(id => {
    const existing = project.variants?.[id.id]
    return !existing || existing.sourceHash !== sourceHash || !existing.title
  })
  if (!pending.length) return project

  const title = project.type === 'imagetext' ? project.master.imageText?.title || project.title : project.title
  const bodyText =
    project.type === 'imagetext'
      ? project.master.imageText?.caption || ''
      : project.master.markdown || ''

  const [briefPlan, titlePlan] = await Promise.all([
    planPublishBriefs({ title, bodyText, platforms: pending, projectId: project.id }).catch(() => null),
    planTitleAdaptation({ title, bodyText, platforms: pending, projectId: project.id }).catch(() => null),
  ])

  const variants: Record<string, PlatformVariant> = { ...(project.variants || {}) }
  let changed = false
  for (const platform of pending) {
    const brief = briefPlan?.briefs?.[platform.id]
    const adaptedTitle = brief?.title || titlePlan?.titles?.[platform.id]
    if (!brief && !adaptedTitle) continue
    variants[platform.id] = {
      platform: platform.id,
      ...(adaptedTitle ? { title: adaptedTitle } : {}),
      ...(brief?.summary ? { summary: brief.summary } : {}),
      ...(brief?.tags?.length ? { tags: brief.tags } : {}),
      generatedAt: now,
      sourceHash,
    }
    changed = true
  }
  return changed ? { ...project, variants } : project
}
