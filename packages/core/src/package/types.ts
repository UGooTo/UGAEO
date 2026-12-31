/**
 * `.ugaeo` 导出/导入包类型（方案 §10）
 *
 * 明文包是 zip：manifest.json + data/*.json；加密包把全部 section 打包成一个
 * data/payload.enc（AES-GCM 256，PBKDF2-SHA256），manifest 记 kdf 参数与明文 checksum。
 */
import type { ContentProject } from '../content/types'
import type { Lead, MetricSnapshotRecord, PublishJob, Review } from '../insights/types'
import type { BrandProfile, KnowledgeDoc } from '../knowledge/types'
import type { PlaybookItem, PolicyVersion } from '../rsi/types'
import type { TopicIdea, ViralTemplate } from '../topics/types'

export type PackageErrorCode =
  | 'bad_format'
  | 'bad_schema'
  | 'version_too_new'
  | 'bad_checksum'
  | 'bad_password'
  | 'encrypted_required'

export class PackageError extends Error {
  code: PackageErrorCode
  constructor(code: PackageErrorCode, message: string) {
    super(message)
    this.name = 'PackageError'
    this.code = code
  }
}

export interface PackagePlatformPreset {
  id: string
  name: string
  platformIds: string[]
  contentTypes: string[]
  builtin?: boolean
  order: number
  defaultSelected?: boolean
}

export interface PackagePlatformPrefs {
  id?: string
  hiddenPlatformIds: string[]
  recommendedPresetId?: string
}

export interface PackageSections {
  playbook?: {
    items?: PlaybookItem[]
    policies?: PolicyVersion[]
    evalCases?: unknown[]
  }
  knowledge?: {
    docs?: KnowledgeDoc[]
    brandProfile?: BrandProfile | null
  }
  presets?: {
    presets?: PackagePlatformPreset[]
    prefs?: PackagePlatformPrefs | null
  }
  projects?: {
    projects?: ContentProject[]
    jobs?: PublishJob[]
    snapshots?: MetricSnapshotRecord[]
  }
  leads?: {
    leads?: Lead[]
    reviews?: Review[]
  }
  /** v5.1：选题库与我的模板 */
  topics?: {
    ideas?: TopicIdea[]
    templates?: ViralTemplate[]
  }
}

export interface PackageManifest {
  schema: 'ugaeo.package'
  schemaVersion: 1
  exportedAt: number
  appVersion: string
  encrypted: boolean
  checksum: string
  sections: {
    playbook: number
    knowledgeDocs: number
    brandProfile: boolean
    presets: number
    projects: number
    leads: number
    /** v5.1：选题 + 我的模板数量（旧包可缺省） */
    topics?: number
  }
  excludes: string[]
  kdf?: { salt: string; iterations: number; iv: string }
}

export interface InspectedPackage {
  manifest: PackageManifest
  sections: PackageSections
}

export const PACKAGE_EXCLUDES = ['apiKey', 'accountSession', 'cookies', 'attributionToken']
