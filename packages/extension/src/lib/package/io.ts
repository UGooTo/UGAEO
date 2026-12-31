/**
 * `.ugaeo` 导出（从 IndexedDB 收集 → core 打包 → 下载）
 */
import {
  buildPackage,
  type BrandProfile,
  type ContentProject,
  type KnowledgeDoc,
  type Lead,
  type MetricSnapshotRecord,
  type PackageManifest,
  type PackagePlatformPrefs,
  type PackagePlatformPreset,
  type PackageSections,
  type PlaybookItem,
  type PolicyVersion,
  type PublishJob,
  type Review,
  type TopicIdea,
  type ViralTemplate,
} from '@ugaeo/core'
import { dbGet, dbGetAll } from '../db/db'
import type { PlatformPrefs, PlatformPreset } from '../db/presets'

export interface ExportOptions {
  includeKnowledge: boolean
  includePresets: boolean
  includeProjects: boolean
  includeLeads: boolean
  /** v5.1：选题库与我的模板（默认包含） */
  includeTopics?: boolean
  password?: string
}

export function packageFilename(now = Date.now()): string {
  const d = new Date(now)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `ugaeo-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.ugaeo`
}

export async function collectExportSections(options: ExportOptions): Promise<PackageSections> {
  const sections: PackageSections = {}
  const [items, policies, evalCases] = await Promise.all([
    dbGetAll<PlaybookItem>('playbookItems'),
    dbGetAll<PolicyVersion>('policyVersions'),
    dbGetAll<Record<string, unknown>>('evalCases'),
  ])
  sections.playbook = { items, policies, evalCases }

  if (options.includeKnowledge) {
    const [docs, brand] = await Promise.all([
      dbGetAll<KnowledgeDoc>('knowledgeDocs'),
      dbGet<BrandProfile>('brandProfiles', 'main'),
    ])
    sections.knowledge = {
      docs: docs.filter(doc => doc.namespace === 'brand'),
      brandProfile: brand || null,
    }
  }

  if (options.includePresets) {
    const [presets, prefs] = await Promise.all([
      dbGetAll<PlatformPreset>('platformPresets'),
      dbGet<PlatformPrefs>('platformPrefs', 'main'),
    ])
    sections.presets = {
      presets: presets as unknown as PackagePlatformPreset[],
      prefs: (prefs as unknown as PackagePlatformPrefs) || null,
    }
  }

  if (options.includeProjects) {
    const [projects, jobs, snapshots] = await Promise.all([
      dbGetAll<ContentProject>('projects'),
      dbGetAll<PublishJob>('publishJobs'),
      dbGetAll<MetricSnapshotRecord>('metricSnapshots'),
    ])
    sections.projects = { projects, jobs, snapshots }
  }

  if (options.includeLeads) {
    const [leads, reviews] = await Promise.all([
      dbGetAll<Lead>('leads'),
      dbGetAll<Review>('reviews'),
    ])
    sections.leads = { leads, reviews }
  }

  if (options.includeTopics !== false) {
    const [ideas, templates] = await Promise.all([
      dbGetAll<TopicIdea>('topicIdeas'),
      dbGetAll<ViralTemplate>('viralTemplates'),
    ])
    if (ideas.length || templates.length) sections.topics = { ideas, templates }
  }
  return sections
}

export async function exportPackageFile(
  options: ExportOptions,
  meta: { now?: number; version?: string } = {}
): Promise<{ filename: string; bytes: Uint8Array; manifest: PackageManifest }> {
  const now = meta.now ?? Date.now()
  const sections = await collectExportSections(options)
  const version = meta.version || (() => {
    try {
      return chrome.runtime.getManifest?.().version || '2.12.0'
    } catch {
      return '2.12.0'
    }
  })()
  const { bytes, manifest } = await buildPackage({
    sections,
    appVersion: version,
    now,
    ...(options.password ? { password: options.password } : {}),
  })
  return { filename: packageFilename(now), bytes, manifest }
}

export function downloadBytes(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
