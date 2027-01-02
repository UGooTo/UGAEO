/**
 * 操作暂存（operation drafts）
 *
 * 目标：用户还没做完的输入、已经花算力拿到的 AI 结果，都不该因为切页面 / 刷新 /
 * 关标签页而消失。所有暂存统一放 `chrome.storage.local` 的 `opDraft:<key>` 下，
 * 并在 `opDraftIndex` 里记一份索引，方便「设置 → 数据与备份 → 操作暂存」查看与清理。
 *
 * 生命周期：
 * - 写入：界面改动防抖后写入；AI 结果一返回就写入（即便页面已经切走也不丢）
 * - 恢复：页面 / 工作台重新挂载时读取并填回
 * - 删除：只在用户明确完成（如入库存档、清空输入）或手动「清空操作暂存」时删除
 */

export const OP_DRAFT_PREFIX = 'opDraft:'
const INDEX_KEY = 'opDraftIndex'

export interface OperationDraftEntry {
  key: string
  label: string
  updatedAt: number
}

interface StoredDraft<T> {
  value: T
  updatedAt: number
}

/** 索引写入串行化：多个暂存同时落盘时，避免互相覆盖对方刚加上的条目 */
let indexQueue: Promise<unknown> = Promise.resolve()

function updateIndexEntry(key: string, label: string, updatedAt: number | null): Promise<void> {
  const task = indexQueue.then(async () => {
    const stored = await chrome.storage.local.get(INDEX_KEY)
    const list: OperationDraftEntry[] = Array.isArray(stored[INDEX_KEY])
      ? (stored[INDEX_KEY] as OperationDraftEntry[])
      : []
    const next = list.filter(item => item && item.key !== key)
    if (updatedAt !== null) next.push({ key, label: label || key, updatedAt })
    await chrome.storage.local.set({ [INDEX_KEY]: next })
  })
  indexQueue = task.catch(() => undefined)
  return task.catch(() => undefined)
}

export async function readOperationDraft<T>(key: string): Promise<T | null> {
  try {
    const storedKey = OP_DRAFT_PREFIX + key
    const stored = await chrome.storage.local.get(storedKey)
    const entry = stored[storedKey] as StoredDraft<T> | undefined
    if (!entry || entry.value === undefined) return null
    return entry.value
  } catch {
    return null
  }
}

export async function writeOperationDraft<T>(key: string, value: T, label?: string): Promise<void> {
  try {
    const updatedAt = Date.now()
    await chrome.storage.local.set({ [OP_DRAFT_PREFIX + key]: { value, updatedAt } })
    await updateIndexEntry(key, label || key, updatedAt)
  } catch {
    // 暂存失败不阻塞主流程：界面状态仍在内存里，下次改动会重试
  }
}

export async function removeOperationDraft(key: string): Promise<void> {
  try {
    await chrome.storage.local.remove(OP_DRAFT_PREFIX + key)
    await updateIndexEntry(key, key, null)
  } catch {
    // 忽略
  }
}

/** 列出所有操作暂存（按最近更新倒序） */
export async function listOperationDrafts(): Promise<OperationDraftEntry[]> {
  try {
    const stored = await chrome.storage.local.get(INDEX_KEY)
    const list: OperationDraftEntry[] = Array.isArray(stored[INDEX_KEY])
      ? (stored[INDEX_KEY] as OperationDraftEntry[])
      : []
    return list
      .filter(item => item && typeof item.key === 'string')
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
  } catch {
    return []
  }
}

/** 清空全部操作暂存（用户在「数据与备份」里手动清理时调用） */
export async function clearOperationDrafts(): Promise<number> {
  const list = await listOperationDrafts()
  const keys = list.map(item => OP_DRAFT_PREFIX + item.key)
  try {
    if (keys.length) await chrome.storage.local.remove(keys)
    await chrome.storage.local.remove(INDEX_KEY)
  } catch {
    // 忽略
  }
  return list.length
}
