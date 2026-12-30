/**
 * ContentProject 仓库（IndexedDB projects 表）
 */
import type { ContentProject } from '@ugaeo/core'
import { dbDelete, dbGet, dbGetAll, dbPut, serialWrite } from './db'

export async function listProjects(): Promise<ContentProject[]> {
  const all = await dbGetAll<ContentProject>('projects')
  return all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
}

export async function getProject(id: string): Promise<ContentProject | null> {
  const value = await dbGet<ContentProject>('projects', id)
  return value || null
}

export function putProject(project: ContentProject): Promise<void> {
  return serialWrite(() => dbPut('projects', project))
}

export function deleteProject(id: string): Promise<void> {
  return serialWrite(() => dbDelete('projects', id))
}
