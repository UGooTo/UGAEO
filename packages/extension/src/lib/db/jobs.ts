/**
 * 发布任务仓库（publishJobs 表）
 */
import type { PublishJob } from '@ugaeo/core'
import { dbGetAll, dbPut, serialWrite } from './db'

export async function listJobs(): Promise<PublishJob[]> {
  const all = await dbGetAll<PublishJob>('publishJobs')
  return all.sort((a, b) => (b.startedAt || b.finishedAt || 0) - (a.startedAt || a.finishedAt || 0))
}

export async function listJobsByProject(projectId: string): Promise<PublishJob[]> {
  const all = await listJobs()
  return all.filter(job => job.projectId === projectId)
}

export function saveJob(job: PublishJob): Promise<void> {
  return serialWrite(() => dbPut('publishJobs', job))
}
