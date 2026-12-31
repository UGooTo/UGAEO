/**
 * 模板目录（v5.2）：内置 8 个 + 我的模板，并附「本账号实测」统计
 */
import {
  BUILTIN_VIRAL_TEMPLATES,
  computeTemplateStats,
  type ContentProject,
  type Lead,
  type MetricSnapshotRecord,
  type TemplateStat,
  type ViralTemplate,
} from '@ugaeo/core'
import { listProjects } from '../content/project-service'
import { listLeads } from '../db/leads'
import { listSnapshots } from '../db/metrics'
import { listMyTemplates } from '../db/viral-templates'

export interface TemplateCatalog {
  builtin: ViralTemplate[]
  mine: ViralTemplate[]
  all: ViralTemplate[]
  stats: Record<string, TemplateStat>
}

export function mergeTemplateCatalog(
  mine: ViralTemplate[],
  projects: ContentProject[],
  snapshots: MetricSnapshotRecord[],
  leads: Lead[]
): TemplateCatalog {
  const builtin = [...BUILTIN_VIRAL_TEMPLATES]
  const mineSorted = [...mine].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
  return {
    builtin,
    mine: mineSorted,
    all: [...builtin, ...mineSorted],
    stats: computeTemplateStats(projects, snapshots, leads),
  }
}

export async function loadTemplateCatalog(): Promise<TemplateCatalog> {
  const [mine, projects, snapshots, leads] = await Promise.all([
    listMyTemplates(),
    listProjects(),
    listSnapshots(),
    listLeads(),
  ])
  return mergeTemplateCatalog(mine, projects, snapshots, leads)
}
