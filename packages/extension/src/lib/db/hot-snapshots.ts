/**
 * 热榜缓存仓库（hotSnapshots 表，keyPath = platform）
 */
import type { HotBoard } from '@ugaeo/core'
import { dbGet, dbGetAll, dbPut, serialWrite } from './db'

interface HotSnapshotRecord extends HotBoard {
  id: string
}

const LEGACY_CACHE_KEYS = ['hotlistCache:weibo', 'hotlistCache:douyin', 'hotlistCache:zhihu']

export async function getHotSnapshot(platform: string): Promise<HotBoard | null> {
  const row = await dbGet<HotSnapshotRecord>('hotSnapshots', platform)
  if (!row) return null
  const { id: _id, ...board } = row
  return board
}

export async function listHotSnapshots(): Promise<HotBoard[]> {
  const rows = await dbGetAll<HotSnapshotRecord>('hotSnapshots')
  return rows
    .map(({ id: _id, ...board }) => board)
    .sort((a, b) => (b.fetchedAt || 0) - (a.fetchedAt || 0))
}

export function saveHotSnapshot(board: HotBoard): Promise<void> {
  return serialWrite(() => dbPut('hotSnapshots', { ...board, id: board.platform }))
}

/** 清掉 v5 阶段一写在 chrome.storage.local 的旧热榜缓存键（幂等） */
export async function clearLegacyHotlistCache(): Promise<void> {
  try {
    const storage = (globalThis as { chrome?: { storage?: { local?: { remove?: (keys: string[]) => Promise<void> } } } })
      .chrome?.storage?.local
    if (storage?.remove) await storage.remove(LEGACY_CACHE_KEYS)
  } catch {
    // 清理失败不影响功能
  }
}
