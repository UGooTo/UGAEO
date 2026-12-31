/**
 * 潜力自检的「账号历史」数据源（v5.2）
 *
 * 把本机已有的项目、指标快照与线索整理成 PotentialHistoryItem[]：
 * 每个（项目 × 平台）取最新快照，线索按项目归集。
 * 没有快照也没有线索的项目不进历史（避免把空草稿当成「历史表现」）。
 */
import type { ContentProject, Lead, MetricSnapshotRecord, PotentialHistoryItem } from '@ugaeo/core'
import { listProjects } from '../content/project-service'
import { listLeads } from '../db/leads'
import { listSnapshots } from '../db/metrics'

export function buildPotentialHistory(
  projects: ContentProject[],
  snapshots: MetricSnapshotRecord[],
  leads: Lead[]
): PotentialHistoryItem[] {
  const leadCount = new Map<string, number>()
  for (const lead of leads) {
    if (!lead.projectId) continue
    leadCount.set(lead.projectId, (leadCount.get(lead.projectId) || 0) + 1)
  }

  const latest = new Map<string, MetricSnapshotRecord>()
  for (const snap of snapshots) {
    const key = `${snap.projectId}|${snap.platform}`
    const prev = latest.get(key)
    if (!prev || (snap.at || 0) > (prev.at || 0)) latest.set(key, snap)
  }
  const byProject = new Map<string, MetricSnapshotRecord[]>()
  for (const snap of latest.values()) {
    const list = byProject.get(snap.projectId) || []
    list.push(snap)
    byProject.set(snap.projectId, list)
  }

  const out: PotentialHistoryItem[] = []
  for (const project of projects) {
    const projectLeads = leadCount.get(project.id) || 0
    const meta = project.meta as Record<string, unknown> | undefined
    const templateId = typeof meta?.templateId === 'string' ? meta.templateId : undefined
    const snaps = byProject.get(project.id) || []
    if (!snaps.length) {
      if (projectLeads > 0) {
        out.push({
          title: project.title,
          tags: project.tags,
          leads: projectLeads,
          ...(templateId ? { templateId } : {}),
        })
      }
      continue
    }
    for (const snap of snaps) {
      out.push({
        platform: snap.platform,
        title: project.title,
        tags: project.tags,
        ...(typeof snap.views === 'number' ? { views: snap.views } : {}),
        interactions: (snap.likes || 0) + (snap.comments || 0) + (snap.collects || 0) + (snap.shares || 0),
        leads: projectLeads,
        ...(templateId ? { templateId } : {}),
      })
    }
  }
  return out
}

export async function loadPotentialHistory(): Promise<PotentialHistoryItem[]> {
  const [projects, snapshots, leads] = await Promise.all([listProjects(), listSnapshots(), listLeads()])
  return buildPotentialHistory(projects, snapshots, leads)
}
