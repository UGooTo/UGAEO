/**
 * 「我的模板」仓库（viralTemplates 表，v5.1）
 */
import type { ViralTemplate } from '@ugaeo/core'
import { dbDelete, dbGetAll, dbPut, serialWrite } from './db'

export async function listMyTemplates(): Promise<ViralTemplate[]> {
  const all = await dbGetAll<ViralTemplate>('viralTemplates')
  return all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
}

export function saveMyTemplate(template: ViralTemplate): Promise<void> {
  return serialWrite(() => dbPut('viralTemplates', template))
}

export function deleteMyTemplate(id: string): Promise<void> {
  return serialWrite(() => dbDelete('viralTemplates', id))
}
