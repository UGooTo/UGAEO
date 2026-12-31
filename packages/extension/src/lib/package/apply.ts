/**
 * `.ugaeo` 导入：预览 → 合并/覆盖 → 导入前快照 → 可撤销
 *
 * 合并（默认）：同 id 取更新时间较新的；本地独有保留；内容项目同 id 冲突时
 * 保留本地并把导入的另存为 `${id}-imported-${ts}`；知识库切片由 rawText 重建。
 * 覆盖：清空对应 section 的 store 再写入（界面需二次确认）。
 */
import {
  chunkKnowledgeText,
  inspectPackage,
  type BrandProfile,
  type ContentProject,
  type KnowledgeChunk,
  type KnowledgeDoc,
  type Lead,
  type MetricSnapshotRecord,
  type PackageManifest,
  type PackagePlatformPreset,
  type PackageSections,
  type PlaybookItem,
  type PolicyVersion,
  type PublishJob,
  type Review,
  type TopicIdea,
  type ViralTemplate,
} from '@ugaeo/core'
import { dbClear, dbDelete, dbGet, dbGetAll, dbPut, dbPutMany, type StoreName } from '../db/db'
import type { PlatformPrefs, PlatformPreset } from '../db/presets'

export interface SectionCount {
  added: number
  updated: number
  skipped: number
  conflicts: number
}

export interface ImportPreview {
  manifest: PackageManifest
  sections: PackageSections
  counts: {
    playbookItems: SectionCount
    policies: SectionCount
    knowledgeDocs: SectionCount
    brandProfile: 'add' | 'update' | 'skip'
    presets: SectionCount
    projects: SectionCount
    leads: SectionCount
    topics: SectionCount
  }
  conflicts: Array<{ kind: 'project' | 'lead' | 'doc' | 'playbook'; id: string; title?: string }>
}

interface ExistingData {
  playbookItems: PlaybookItem[]
  policies: PolicyVersion[]
  evalCases: Array<Record<string, unknown>>
  docs: KnowledgeDoc[]
  brand: BrandProfile | null
  presets: PlatformPreset[]
  prefs: PlatformPrefs | null
  projects: ContentProject[]
  jobs: PublishJob[]
  snapshots: MetricSnapshotRecord[]
  leads: Lead[]
  reviews: Review[]
  topicIdeas: TopicIdea[]
  viralTemplates: ViralTemplate[]
}

const emptyCount = (): SectionCount => ({ added: 0, updated: 0, skipped: 0, conflicts: 0 })

async function loadExisting(): Promise<ExistingData> {
  const [playbookItems, policies, evalCases, docs, brand, presets, prefs, projects, jobs, snapshots, leads, reviews, topicIdeas, viralTemplates] = await Promise.all([
    dbGetAll<PlaybookItem>('playbookItems'),
    dbGetAll<PolicyVersion>('policyVersions'),
    dbGetAll<Record<string, unknown>>('evalCases'),
    dbGetAll<KnowledgeDoc>('knowledgeDocs'),
    dbGet<BrandProfile>('brandProfiles', 'main'),
    dbGetAll<PlatformPreset>('platformPresets'),
    dbGet<PlatformPrefs>('platformPrefs', 'main'),
    dbGetAll<ContentProject>('projects'),
    dbGetAll<PublishJob>('publishJobs'),
    dbGetAll<MetricSnapshotRecord>('metricSnapshots'),
    dbGetAll<Lead>('leads'),
    dbGetAll<Review>('reviews'),
    dbGetAll<TopicIdea>('topicIdeas'),
    dbGetAll<ViralTemplate>('viralTemplates'),
  ])
  return {
    playbookItems,
    policies,
    evalCases,
    docs,
    brand: brand || null,
    presets,
    prefs: prefs || null,
    projects,
    jobs,
    snapshots,
    leads,
    reviews,
    topicIdeas,
    viralTemplates,
  }
}

interface PlannedWrite {
  puts: Array<{ store: StoreName; row: unknown }>
  counts: ImportPreview['counts']
  conflicts: ImportPreview['conflicts']
}

function idOf(row: unknown): string {
  return String((row as { id?: unknown })?.id || '')
}

function timeOf(row: unknown, field: 'updatedAt' | 'createdAt' | 'startedAt'): number {
  const value = Number((row as Record<string, unknown>)?.[field] || 0)
  return Number.isFinite(value) ? value : 0
}

function planMerge(sections: PackageSections, existing: ExistingData, now: number): PlannedWrite {
  const suffix = now.toString(36)
  const puts: PlannedWrite['puts'] = []
  const counts: ImportPreview['counts'] = {
    playbookItems: emptyCount(),
    policies: emptyCount(),
    knowledgeDocs: emptyCount(),
    brandProfile: 'skip',
    presets: emptyCount(),
    projects: emptyCount(),
    leads: emptyCount(),
    topics: emptyCount(),
  }
  const conflicts: ImportPreview['conflicts'] = []

  // 1) 经验与策略
  const existingItems = new Map(existing.playbookItems.map(item => [item.id, item]))
  for (const item of sections.playbook?.items || []) {
    const current = existingItems.get(item.id)
    if (!current) {
      puts.push({ store: 'playbookItems', row: item })
      counts.playbookItems.added += 1
    } else if (timeOf(item, 'updatedAt') > timeOf(current, 'updatedAt')) {
      puts.push({ store: 'playbookItems', row: item })
      counts.playbookItems.updated += 1
    } else {
      counts.playbookItems.skipped += 1
    }
  }
  const existingPolicies = new Map(existing.policies.map(item => [item.id, item]))
  for (const policy of sections.playbook?.policies || []) {
    const current = existingPolicies.get(policy.id)
    if (!current) {
      puts.push({ store: 'policyVersions', row: policy })
      counts.policies.added += 1
    } else if (timeOf(policy, 'createdAt') > timeOf(current, 'createdAt')) {
      puts.push({ store: 'policyVersions', row: policy })
      counts.policies.updated += 1
    } else {
      counts.policies.skipped += 1
    }
  }
  const existingEvalIds = new Set(existing.evalCases.map(idOf))
  for (const evalCase of sections.playbook?.evalCases || []) {
    const id = idOf(evalCase)
    if (!id || existingEvalIds.has(id)) continue
    puts.push({ store: 'evalCases', row: evalCase })
  }

  // 2) 知识库
  const existingDocs = new Map(existing.docs.map(doc => [doc.id, doc]))
  for (const doc of sections.knowledge?.docs || []) {
    if (doc.namespace !== 'brand') continue
    const current = existingDocs.get(doc.id)
    if (!current) {
      puts.push({ store: 'knowledgeDocs', row: doc })
      puts.push({ store: 'knowledgeChunks', row: buildChunks(doc) })
      counts.knowledgeDocs.added += 1
    } else if (timeOf(doc, 'updatedAt') > timeOf(current, 'updatedAt')) {
      puts.push({ store: 'knowledgeDocs', row: doc })
      puts.push({ store: 'knowledgeChunks', row: buildChunks(doc) })
      counts.knowledgeDocs.updated += 1
    } else {
      counts.knowledgeDocs.skipped += 1
    }
  }
  const incomingBrand = sections.knowledge?.brandProfile || null
  if (incomingBrand) {
    if (!existing.brand) counts.brandProfile = 'add'
    else if (timeOf(incomingBrand, 'updatedAt') > timeOf(existing.brand, 'updatedAt')) counts.brandProfile = 'update'
    if (counts.brandProfile !== 'skip') puts.push({ store: 'brandProfiles', row: { ...incomingBrand, id: 'main' } })
  }

  // 3) 平台分组
  const existingPresets = new Map(existing.presets.map(item => [item.id, item]))
  for (const raw of (sections.presets?.presets || []) as PackagePlatformPreset[]) {
    const preset = { ...raw, id: raw.id } as unknown as PlatformPreset
    if (!preset.id) continue
    const current = existingPresets.get(preset.id)
    if (!current) {
      puts.push({ store: 'platformPresets', row: preset })
      counts.presets.added += 1
    } else if (JSON.stringify(current) !== JSON.stringify(preset)) {
      puts.push({ store: 'platformPresets', row: preset })
      counts.presets.updated += 1
    } else {
      counts.presets.skipped += 1
    }
  }
  const incomingPrefs = sections.presets?.prefs
  if (incomingPrefs) {
    const current = existing.prefs
    const hidden = Array.from(new Set([...(current?.hiddenPlatformIds || []), ...(incomingPrefs.hiddenPlatformIds || [])]))
    const merged: PlatformPrefs = {
      id: 'main',
      hiddenPlatformIds: hidden,
      ...(incomingPrefs.recommendedPresetId || current?.recommendedPresetId
        ? { recommendedPresetId: incomingPrefs.recommendedPresetId || current?.recommendedPresetId }
        : {}),
    }
    if (JSON.stringify(merged) !== JSON.stringify(current)) puts.push({ store: 'platformPrefs', row: merged })
  }

  // 4) 内容项目：同 id 冲突保留本地，导入的换新 id 并重映射发布任务/指标
  const projectIdMap = new Map<string, string>()
  const existingProjects = new Map(existing.projects.map(project => [project.id, project]))
  for (const project of sections.projects?.projects || []) {
    const current = existingProjects.get(project.id)
    if (!current) {
      puts.push({ store: 'projects', row: project })
      counts.projects.added += 1
      continue
    }
    const same =
      current.title === project.title &&
      timeOf(current, 'updatedAt') === timeOf(project, 'updatedAt') &&
      JSON.stringify(current.master || {}) === JSON.stringify(project.master || {})
    if (same) {
      counts.projects.skipped += 1
      continue
    }
    const newId = `${project.id}-imported-${suffix}`
    projectIdMap.set(project.id, newId)
    puts.push({ store: 'projects', row: { ...project, id: newId } })
    counts.projects.conflicts += 1
    counts.projects.added += 1
    conflicts.push({ kind: 'project', id: project.id, title: project.title })
  }
  const existingJobs = new Set(existing.jobs.map(job => job.id))
  for (const job of sections.projects?.jobs || []) {
    const mappedProjectId = projectIdMap.get(job.projectId) || job.projectId
    const id = mappedProjectId !== job.projectId ? `${job.id}-imp-${suffix}` : job.id
    if (existingJobs.has(id) && mappedProjectId === job.projectId) {
      counts.projects.skipped += 1
      continue
    }
    puts.push({ store: 'publishJobs', row: { ...job, id, projectId: mappedProjectId } })
  }
  const existingSnapshotIds = new Set(existing.snapshots.map(snap => snap.id))
  for (const snap of sections.projects?.snapshots || []) {
    const mappedProjectId = projectIdMap.get(snap.projectId) || snap.projectId
    const id = mappedProjectId !== snap.projectId ? `${snap.id}-imp-${suffix}` : snap.id
    if (existingSnapshotIds.has(id)) continue
    puts.push({ store: 'metricSnapshots', row: { ...snap, id, projectId: mappedProjectId } })
  }

  // 5) 线索与复盘
  const existingLeads = new Map(existing.leads.map(lead => [lead.id, lead]))
  for (const lead of sections.leads?.leads || []) {
    const current = existingLeads.get(lead.id)
    if (!current) {
      puts.push({ store: 'leads', row: lead })
      counts.leads.added += 1
    } else if (timeOf(lead, 'updatedAt') > timeOf(current, 'updatedAt')) {
      puts.push({ store: 'leads', row: lead })
      counts.leads.updated += 1
    } else {
      counts.leads.skipped += 1
    }
  }
  const existingReviews = new Map(existing.reviews.map(review => [review.id, review]))
  for (const review of sections.leads?.reviews || []) {
    const current = existingReviews.get(review.id)
    if (!current) {
      puts.push({ store: 'reviews', row: review })
      counts.leads.added += 1
    } else if (timeOf(review, 'createdAt') > timeOf(current, 'createdAt')) {
      puts.push({ store: 'reviews', row: review })
      counts.leads.updated += 1
    } else {
      counts.leads.skipped += 1
    }
  }

  // 6) 选题库与我的模板（v5.1）
  const existingIdeas = new Map(existing.topicIdeas.map(item => [item.id, item]))
  for (const idea of sections.topics?.ideas || []) {
    const current = existingIdeas.get(idea.id)
    if (!current) {
      puts.push({ store: 'topicIdeas', row: idea })
      counts.topics.added += 1
    } else if (timeOf(idea, 'updatedAt') > timeOf(current, 'updatedAt')) {
      puts.push({ store: 'topicIdeas', row: idea })
      counts.topics.updated += 1
    } else {
      counts.topics.skipped += 1
    }
  }
  const existingTemplates = new Map(existing.viralTemplates.map(item => [item.id, item]))
  for (const tpl of sections.topics?.templates || []) {
    const current = existingTemplates.get(tpl.id)
    if (!current) {
      puts.push({ store: 'viralTemplates', row: tpl })
      counts.topics.added += 1
    } else if (timeOf(tpl, 'updatedAt') > timeOf(current, 'updatedAt')) {
      puts.push({ store: 'viralTemplates', row: tpl })
      counts.topics.updated += 1
    } else {
      counts.topics.skipped += 1
    }
  }

  return { puts, counts, conflicts }
}

function buildChunks(doc: KnowledgeDoc): KnowledgeChunk[] {
  return chunkKnowledgeText(doc.rawText || '').map((draft, index) => ({
    id: `${doc.id}:${index}`,
    docId: doc.id,
    namespace: doc.namespace,
    kind: doc.kind,
    order: index,
    text: draft.text,
    headingPath: draft.headingPath,
    chars: draft.chars,
    hash: draft.hash,
  }))
}

export async function loadPackagePreview(bytes: Uint8Array, options: { password?: string } = {}): Promise<ImportPreview> {
  const { manifest, sections } = await inspectPackage(bytes, options)
  const existing = await loadExisting()
  const now = manifest.exportedAt || Date.now()
  const plan = planMerge(sections, existing, now)
  return { manifest, sections, counts: plan.counts, conflicts: plan.conflicts }
}

function includedStores(sections: PackageSections): StoreName[] {
  const stores: StoreName[] = ['playbookItems', 'policyVersions', 'evalCases']
  if (sections.knowledge) stores.push('knowledgeDocs', 'knowledgeChunks', 'brandProfiles')
  if (sections.presets) stores.push('platformPresets', 'platformPrefs')
  if (sections.projects) stores.push('projects', 'publishJobs', 'metricSnapshots')
  if (sections.leads) stores.push('leads', 'reviews')
  if (sections.topics) stores.push('topicIdeas', 'viralTemplates')
  return stores
}

interface BackupRecord {
  id: string
  createdAt: number
  stores: Partial<Record<StoreName, unknown[]>>
}

const BACKUP_LIMIT = 5
const BACKUP_TTL_MS = 7 * 86400000

async function createBackup(stores: StoreName[], now: number): Promise<string> {
  const id = `backup-${now}-${Math.random().toString(36).slice(2, 6)}`
  const snapshot: BackupRecord = { id, createdAt: now, stores: {} }
  for (const store of stores) snapshot.stores[store] = await dbGetAll(store)
  await dbPut('backups', snapshot)
  // 只保留最近 5 份且在 7 天内
  const backups = (await dbGetAll<BackupRecord>('backups')).sort((a, b) => b.createdAt - a.createdAt)
  for (const [index, item] of backups.entries()) {
    if (index >= BACKUP_LIMIT || now - item.createdAt > BACKUP_TTL_MS) await dbDelete('backups', item.id)
  }
  return id
}

export interface ApplyImportOptions {
  mode: 'merge' | 'replace'
  now?: number
}

export interface ApplyImportResult {
  backupId: string
  counts: ImportPreview['counts']
  conflicts: ImportPreview['conflicts']
}

export async function applyImport(preview: ImportPreview, options: ApplyImportOptions): Promise<ApplyImportResult> {
  const now = options.now ?? Date.now()
  const sections = preview.sections
  const stores = includedStores(sections)
  const backupId = await createBackup(stores, now)

  if (options.mode === 'replace') {
    for (const store of stores) await dbClear(store)
    const chunks: Array<{ store: StoreName; row: unknown }> = []
    for (const item of sections.playbook?.items || []) chunks.push({ store: 'playbookItems', row: item })
    for (const policy of sections.playbook?.policies || []) chunks.push({ store: 'policyVersions', row: policy })
    for (const evalCase of sections.playbook?.evalCases || []) if (idOf(evalCase)) chunks.push({ store: 'evalCases', row: evalCase })
    if (sections.knowledge) {
      for (const doc of sections.knowledge.docs || []) {
        chunks.push({ store: 'knowledgeDocs', row: doc })
        for (const chunk of buildChunks(doc)) chunks.push({ store: 'knowledgeChunks', row: chunk })
      }
      if (sections.knowledge.brandProfile) chunks.push({ store: 'brandProfiles', row: { ...sections.knowledge.brandProfile, id: 'main' } })
    }
    if (sections.presets) {
      for (const preset of (sections.presets.presets || []) as PackagePlatformPreset[]) chunks.push({ store: 'platformPresets', row: preset })
      if (sections.presets.prefs) chunks.push({ store: 'platformPrefs', row: { ...sections.presets.prefs, id: 'main' } })
    }
    if (sections.projects) {
      for (const project of sections.projects.projects || []) chunks.push({ store: 'projects', row: project })
      for (const job of sections.projects.jobs || []) chunks.push({ store: 'publishJobs', row: job })
      for (const snap of sections.projects.snapshots || []) chunks.push({ store: 'metricSnapshots', row: snap })
    }
    if (sections.leads) {
      for (const lead of sections.leads.leads || []) chunks.push({ store: 'leads', row: lead })
      for (const review of sections.leads.reviews || []) chunks.push({ store: 'reviews', row: review })
    }
    if (sections.topics) {
      for (const idea of sections.topics.ideas || []) chunks.push({ store: 'topicIdeas', row: idea })
      for (const tpl of sections.topics.templates || []) chunks.push({ store: 'viralTemplates', row: tpl })
    }
    // 逐 store 批量写（backups 已在写前落库）
    const grouped = new Map<StoreName, unknown[]>()
    for (const item of chunks) {
      const list = grouped.get(item.store) || []
      list.push(item.row)
      grouped.set(item.store, list)
    }
    for (const store of stores) {
      const rows = grouped.get(store)
      if (rows?.length) await dbPutMany(store, rows)
    }
    return { backupId, counts: preview.counts, conflicts: preview.conflicts }
  }

  // merge：按计划写入；文档更新先清掉旧切片
  const existing = await loadExisting()
  const plan = planMerge(sections, existing, now)
  const updatedDocIds = new Set<string>()
  // 找出需要更新的文档（在计划里没有直接标记，按 doc 比对判断）
  for (const doc of sections.knowledge?.docs || []) {
    const current = existing.docs.find(item => item.id === doc.id)
    if (current && timeOf(doc, 'updatedAt') > timeOf(current, 'updatedAt')) updatedDocIds.add(doc.id)
  }
  for (const docId of updatedDocIds) {
    const old = existing.docs.find(doc => doc.id === docId)
    if (old) await dbDelete('knowledgeChunks', `${docId}:__none__`).catch(() => undefined)
    const oldChunks = (await dbGetAll<KnowledgeChunk>('knowledgeChunks')).filter(chunk => chunk.docId === docId)
    for (const chunk of oldChunks) await dbDelete('knowledgeChunks', chunk.id)
  }
  // knowledgeChunks 的 puts 是数组形式（一次给整个文档），展开成逐条写
  for (const item of plan.puts) {
    if (item.store === 'knowledgeChunks' && Array.isArray(item.row)) {
      await dbPutMany('knowledgeChunks', item.row)
    } else {
      await dbPut(item.store, item.row)
    }
  }
  return { backupId, counts: plan.counts, conflicts: plan.conflicts }
}

export interface BackupInfo {
  id: string
  createdAt: number
  stores: string[]
  counts: Record<string, number>
}

export async function listBackups(): Promise<BackupInfo[]> {
  const backups = await dbGetAll<BackupRecord>('backups')
  return backups
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(item => ({
      id: item.id,
      createdAt: item.createdAt,
      stores: Object.keys(item.stores),
      counts: Object.fromEntries(Object.entries(item.stores).map(([store, rows]) => [store, Array.isArray(rows) ? rows.length : 0])),
    }))
}

/** 撤销一次导入：用导入前快照把涉及的 store 整表恢复，成功后删除该快照 */
export async function undoImport(backupId: string): Promise<boolean> {
  const backup = await dbGet<BackupRecord>('backups', backupId)
  if (!backup) return false
  for (const [store, rows] of Object.entries(backup.stores) as Array<[StoreName, unknown[]]>) {
    await dbClear(store)
    if (rows?.length) await dbPutMany(store, rows)
  }
  await dbDelete('backups', backupId)
  return true
}
