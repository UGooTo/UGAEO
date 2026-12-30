/**
 * v3 → v4 数据迁移（chrome.storage.local 旧键 → IndexedDB）
 *
 * 原则：
 * - 幂等：固定 ID / 已有项目不覆盖；版本号只在事务完成后写入；
 * - 不删除旧键：保留一个版本供回退与核对，用户手动清理；
 * - 失败不阻塞启动：调用方 catch 后在下次启动重试。
 * 细节见 docs/产品迭代开发方案-v4-终极执行版.md §3.5。
 */
import type { ContentProject, ContentStatus, SyncResult } from '@ugaeo/core'
import { deriveStatusFromJob } from '@ugaeo/core'
import { openDb, requestToPromise, serialWrite, txDone } from './db'

export const DATA_SCHEMA_VERSION_KEY = 'dataSchemaVersion'
export const DATA_SCHEMA_VERSION = 4

export interface MigrationResult {
  from: number
  to: number
  migrated: boolean
  projects: number
  jobs: number
  snapshots: number
  leads: number
  reviews: number
}

const LEGACY_KEYS = [
  'pendingArticle',
  'aiArticleDraft',
  'imageTextDraft',
  'syncHistory',
  'articleSnapshots',
  'contentPerf',
  'inquiries',
  'reviewRounds',
]

function toTimestamp(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function baseProject(
  id: string,
  type: ContentProject['type'],
  title: string,
  now: number,
  extra: Partial<ContentProject> = {}
): ContentProject {
  return {
    id,
    schemaVersion: 1,
    type,
    version: 1,
    title: title || '未命名内容',
    tags: [],
    master: {},
    knowledgeRefs: [],
    status: 'draft',
    variants: {},
    createdAt: now,
    updatedAt: now,
    ...extra,
  }
}

function sameArticle(a: { title?: string; markdown?: string; content?: string }, b: { title?: string; markdown?: string; content?: string }): boolean {
  if (!a || !b) return false
  const at = a.title || ''
  const bt = b.title || ''
  return at === bt && (a.markdown || a.content || '') === (b.markdown || b.content || '')
}

function deriveLegacyStatus(results: SyncResult[], hasPublished: boolean): ContentStatus {
  if (!results.length) return 'draft'
  if (hasPublished) return deriveStatusFromJob(results)
  return results.some(r => r.success) ? 'ready' : 'failed'
}

async function readExistingProjectIds(): Promise<Set<string>> {
  const db = await openDb()
  const tx = db.transaction('projects', 'readonly')
  const keys = await requestToPromise(tx.objectStore('projects').getAllKeys())
  return new Set(keys.map(String))
}

async function migrateToV4(now = Date.now()): Promise<Omit<MigrationResult, 'from' | 'to' | 'migrated'>> {
  const stored = await chrome.storage.local.get(LEGACY_KEYS)
  const existingIds = await readExistingProjectIds()

  const projects = new Map<string, ContentProject>()
  const jobs: Array<Record<string, unknown>> = []
  const snapshots: Array<Record<string, unknown>> = []
  const leads: Array<Record<string, unknown>> = []
  const reviews: Array<Record<string, unknown>> = []

  const addProject = (project: ContentProject) => {
    if (existingIds.has(project.id)) return
    if (!projects.has(project.id)) projects.set(project.id, project)
  }

  // 1. pendingArticle（网页 / 飞书提取）
  const pending = stored.pendingArticle as
    | { title?: string; content?: string; markdown?: string; html?: string; summary?: string; tags?: string[]; cover?: string }
    | undefined
  if (pending && (pending.title || pending.content || pending.markdown || pending.html)) {
    addProject(
      baseProject('legacy:web', 'article', pending.title || '', now, {
        summary: pending.summary,
        tags: Array.isArray(pending.tags) ? pending.tags : [],
        master: {
          markdown: pending.markdown || pending.content || '',
          html: pending.html,
          cover: pending.cover,
        },
        meta: { legacyKey: 'pendingArticle' },
      })
    )
  }

  // 2. aiArticleDraft
  const aiDraft = stored.aiArticleDraft as
    | { title?: string; content?: string; markdown?: string; html?: string; summary?: string; tags?: string[]; cover?: string; imageCount?: number }
    | undefined
  if (aiDraft && (aiDraft.title || aiDraft.markdown || aiDraft.html || aiDraft.content)) {
    if (!sameArticle(pending || {}, aiDraft)) {
      addProject(
        baseProject('legacy:ai', 'article', aiDraft.title || '', now, {
          summary: aiDraft.summary,
          tags: Array.isArray(aiDraft.tags) ? aiDraft.tags : [],
          master: {
            markdown: aiDraft.markdown || aiDraft.content || '',
            html: aiDraft.html,
            cover: aiDraft.cover,
          },
          meta: { legacyKey: 'aiArticleDraft' },
        })
      )
    }
  }

  // 3. imageTextDraft
  const imageDraft = stored.imageTextDraft as
    | { title?: string; caption?: string; tags?: string[]; pages?: unknown[]; style?: string; updatedAt?: number; coverPrompt?: string }
    | undefined
  if (imageDraft && ((Array.isArray(imageDraft.pages) && imageDraft.pages.length > 0) || imageDraft.title)) {
    addProject(
      baseProject('legacy:imagetext', 'imagetext', imageDraft.title || '', toTimestamp(imageDraft.updatedAt, now), {
        tags: Array.isArray(imageDraft.tags) ? imageDraft.tags : [],
        master: {
          imageText: {
            title: imageDraft.title || '',
            caption: imageDraft.caption || '',
            tags: Array.isArray(imageDraft.tags) ? imageDraft.tags : [],
            pages: (Array.isArray(imageDraft.pages) ? imageDraft.pages : []) as never,
            style: imageDraft.style || '清爽白底',
            coverPrompt: imageDraft.coverPrompt,
            updatedAt: toTimestamp(imageDraft.updatedAt, now),
          },
        },
        meta: { legacyKey: 'imageTextDraft' },
      })
    )
  }

  // 4. syncHistory → project + publishJob
  const snapshotsMap = (stored.articleSnapshots || {}) as Record<string, Record<string, unknown>>
  const history = Array.isArray(stored.syncHistory) ? (stored.syncHistory as Array<Record<string, unknown>>) : []
  for (const item of history) {
    const syncId = String(item.id || '')
    if (!syncId) continue
    const projectId = `hist-${syncId}`
    const snapshot = snapshotsMap[syncId]
    const results = Array.isArray(item.results) ? (item.results as SyncResult[]) : []
    const hasPublished = results.some(r => r.success && r.draftOnly === false)
    const startTime = toTimestamp(item.startTime, now)
    const title = String(item.title || snapshot?.title || '未命名文章')

    addProject(
      baseProject(projectId, 'article', title, startTime, {
        status: deriveLegacyStatus(results, hasPublished),
        master: snapshot
          ? {
              markdown: String(snapshot.markdown || snapshot.content || ''),
              html: typeof snapshot.html === 'string' ? snapshot.html : undefined,
              cover: typeof snapshot.cover === 'string' ? snapshot.cover : undefined,
            }
          : {},
        summary: typeof snapshot?.summary === 'string' ? snapshot.summary : undefined,
        tags: Array.isArray(snapshot?.tags) ? (snapshot.tags as string[]) : [],
        createdAt: startTime,
        updatedAt: toTimestamp(item.endTime, startTime),
        publishedAt: hasPublished ? toTimestamp(item.endTime, startTime) : undefined,
        meta: { legacySync: true },
      })
    )

    jobs.push({
      id: `job-${syncId}`,
      projectId,
      syncId,
      kind: hasPublished ? 'publish' : 'draft',
      platforms: Array.isArray(item.platforms) ? item.platforms : results.map(r => r.platform),
      results,
      status: item.status === 'failed' ? 'failed' : item.status === 'syncing' ? 'running' : 'completed',
      startedAt: startTime,
      finishedAt: item.endTime ? toTimestamp(item.endTime, startTime) : undefined,
    })
  }

  // 5. contentPerf → project（必要时）+ metricSnapshots
  const perfRaw = stored.contentPerf
  const perfList: Array<Record<string, unknown>> = Array.isArray(perfRaw)
    ? (perfRaw as Array<Record<string, unknown>>)
    : perfRaw && typeof perfRaw === 'object'
      ? Object.values(perfRaw as Record<string, Record<string, unknown>>)
      : []
  const mapContentId = (contentId: string): string | undefined => {
    const job = jobs.find(j => j.syncId === contentId)
    if (job) return String(job.projectId)
    const candidates = [`perf-${contentId}`, `hist-${contentId}`, 'legacy:web', 'legacy:ai', 'legacy:imagetext']
    return candidates.find(id => projects.has(id) || existingIds.has(id))
  }

  const snapshotIds = new Set<string>()
  for (const raw of perfList) {
    const contentId = String(raw.contentId || '')
    if (!contentId) continue
    let projectId = mapContentId(contentId)
    if (!projectId) {
      projectId = `perf-${contentId}`
      addProject(
        baseProject(projectId, 'article', String(raw.title || '未命名内容'), toTimestamp(raw.createdAt, now), {
          status: 'published',
          tags: raw.topic ? [String(raw.topic)] : [],
          createdAt: toTimestamp(raw.createdAt, now),
          updatedAt: toTimestamp(raw.createdAt, now),
          publishedAt: toTimestamp(raw.createdAt, now),
          meta: { legacyPerf: true, topic: raw.topic, legacyTargets: raw.targets },
        })
      )
    }

    const project = projects.get(projectId)
    if (project && raw.topic && !project.tags.includes(String(raw.topic))) {
      project.tags = [...project.tags, String(raw.topic)]
    }

    const trend = (raw.trend || {}) as Record<string, Array<Record<string, unknown>>>
    const latest = (raw.latest || {}) as Record<string, Record<string, unknown>>
    const platforms = new Set([...Object.keys(trend), ...Object.keys(latest)])
    for (const platform of platforms) {
      const series = Array.isArray(trend[platform]) && trend[platform].length
        ? trend[platform]
        : latest[platform]
          ? [latest[platform]]
          : []
      for (const snap of series) {
        const at = toTimestamp(snap.at, toTimestamp(raw.createdAt, now))
        const id = `${projectId}:${platform}:${at}`
        if (snapshotIds.has(id)) continue
        snapshotIds.add(id)
        snapshots.push({
          id,
          projectId,
          platform,
          at,
          source: typeof snap.source === 'string' ? snap.source : 'manual',
          views: typeof snap.views === 'number' ? snap.views : undefined,
          likes: typeof snap.likes === 'number' ? snap.likes : undefined,
          comments: typeof snap.comments === 'number' ? snap.comments : undefined,
          collects: typeof snap.collects === 'number' ? snap.collects : undefined,
          shares: typeof snap.shares === 'number' ? snap.shares : undefined,
          note: typeof snap.note === 'string' ? snap.note : undefined,
        })
      }
    }
  }

  // 6. inquiries → leads
  const inquiries = Array.isArray(stored.inquiries) ? (stored.inquiries as Array<Record<string, unknown>>) : []
  inquiries.forEach((inq, index) => {
    const id = String(inq.id || `legacy-lead-${index}`)
    const contentId = typeof inq.contentId === 'string' ? inq.contentId : ''
    const at = toTimestamp(inq.at, now)
    leads.push({
      id,
      projectId: contentId ? mapContentId(contentId) : undefined,
      platform: typeof inq.platform === 'string' ? inq.platform : undefined,
      channel: typeof inq.channel === 'string' ? inq.channel : 'other',
      text: typeof inq.text === 'string' ? inq.text : undefined,
      amount: typeof inq.amount === 'number' ? inq.amount : undefined,
      stage: typeof inq.stage === 'string' ? inq.stage : 'new',
      code: typeof inq.code === 'string' ? inq.code : undefined,
      attribution: { method: 'manual', confidence: 'medium', reason: '旧版数据迁移' },
      createdAt: at,
      updatedAt: at,
    })
  })

  // 7. reviewRounds → reviews
  const rounds = Array.isArray(stored.reviewRounds) ? (stored.reviewRounds as Array<Record<string, unknown>>) : []
  rounds.forEach((round, index) => {
    const id = String(round.id || `legacy-review-${index}`)
    const createdAt = toTimestamp(round.createdAt, now)
    const nextActions = Array.isArray(round.nextActions) ? (round.nextActions as unknown[]) : []
    reviews.push({
      id,
      createdAt,
      periodEnd: createdAt,
      contentIds: Array.isArray(round.contentIds) ? round.contentIds : [],
      kpi: round.kpi || {},
      aiSummary: typeof round.summary === 'string' ? round.summary : '',
      findings: [],
      actions: nextActions.map((title, i) => ({
        id: `${id}-action-${i}`,
        type: 'text',
        title: String(title),
        reason: '',
      })),
    })
  })

  const projectList = [...projects.values()]
  const db = await openDb()
  const tx = db.transaction(['projects', 'publishJobs', 'metricSnapshots', 'leads', 'reviews'], 'readwrite')
  for (const project of projectList) tx.objectStore('projects').put(project)
  for (const job of jobs) tx.objectStore('publishJobs').put(job)
  for (const snap of snapshots) tx.objectStore('metricSnapshots').put(snap)
  for (const lead of leads) tx.objectStore('leads').put(lead)
  for (const review of reviews) tx.objectStore('reviews').put(review)
  await txDone(tx)

  return {
    projects: projectList.length,
    jobs: jobs.length,
    snapshots: snapshots.length,
    leads: leads.length,
    reviews: reviews.length,
  }
}

let running: Promise<MigrationResult> | null = null

export function ensureMigrated(): Promise<MigrationResult> {
  if (running) return running
  running = (async () => {
    const stored = await chrome.storage.local.get(DATA_SCHEMA_VERSION_KEY)
    const current = Number(stored[DATA_SCHEMA_VERSION_KEY] || 0)
    if (current >= DATA_SCHEMA_VERSION) {
      return { from: current, to: current, migrated: false, projects: 0, jobs: 0, snapshots: 0, leads: 0, reviews: 0 }
    }
    return serialWrite(async () => {
      const recheck = await chrome.storage.local.get(DATA_SCHEMA_VERSION_KEY)
      const from = Number(recheck[DATA_SCHEMA_VERSION_KEY] || 0)
      if (from >= DATA_SCHEMA_VERSION) {
        return { from, to: from, migrated: false, projects: 0, jobs: 0, snapshots: 0, leads: 0, reviews: 0 }
      }
      const stats = await migrateToV4()
      await chrome.storage.local.set({ [DATA_SCHEMA_VERSION_KEY]: DATA_SCHEMA_VERSION })
      return { from, to: DATA_SCHEMA_VERSION, migrated: true, ...stats }
    })
  })().finally(() => {
    running = null
  })
  return running
}

/** 仅测试用：把迁移版本号清掉（数据表由测试自行清理） */
export async function resetMigrationVersionForTests(): Promise<void> {
  await chrome.storage.local.remove(DATA_SCHEMA_VERSION_KEY)
}
