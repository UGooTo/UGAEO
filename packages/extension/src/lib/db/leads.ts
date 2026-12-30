/**
 * 线索仓库（leads 表）
 */
import type { Lead } from '@ugaeo/core'
import { dbDelete, dbGet, dbGetAll, dbPut, serialWrite } from './db'

export async function listLeads(): Promise<Lead[]> {
  const all = await dbGetAll<Lead>('leads')
  return all.sort((a, b) => b.createdAt - a.createdAt)
}

export async function getLead(id: string): Promise<Lead | null> {
  return (await dbGet<Lead>('leads', id)) || null
}

export function saveLead(lead: Lead): Promise<void> {
  return serialWrite(() => dbPut('leads', lead))
}

export function deleteLead(id: string): Promise<void> {
  return serialWrite(() => dbDelete('leads', id))
}

/** 按去重键查找（联系方式相同即视为同一条线索） */
export async function findLeadByDedupe(dedupeHash: string): Promise<Lead | null> {
  if (!dedupeHash) return null
  const all = await listLeads()
  return all.find(lead => lead.dedupeHash === dedupeHash) || null
}
