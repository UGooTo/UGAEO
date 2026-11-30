/**
 * 效果数据读写（chrome.storage.local）
 *
 * 三张表：contentPerf / inquiries / reviewRounds。
 * 所有写入走串行队列：这里是「读 → 改 → 写」，同步和指标刷新可能同时进来，
 * 并发写会互相覆盖（v2.9.0 的 saveAISettings 踩过一次）。
 */
import type {
  ContentRecord,
  Inquiry,
  MetricsSnapshot,
  PublishTarget,
  ReviewRound,
} from '@ugaeo/core'
import { buildTrackingCode } from '@ugaeo/core'
import { classifyUrl } from './detect'

/** 只要这几个字段，避免与 background 里那份 SyncResult 结构强绑定 */
export interface PublishResultLike {
  platform: string
  success: boolean
  postId?: string
  postUrl?: string
  draftOnly?: boolean
  timestamp?: number
}

export const PERF_KEY = 'contentPerf'
export const INQUIRY_KEY = 'inquiries'
export const ROUND_KEY = 'reviewRounds'

const MAX_RECORDS = 200
const MAX_TREND_POINTS = 12
const MAX_INQUIRIES = 500

let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run as Promise<T>
}

async function readMap(): Promise<Record<string, ContentRecord>> {
  const raw = await chrome.storage.local.get(PERF_KEY)
  return (raw[PERF_KEY] as Record<string, ContentRecord>) || {}
}

async function writeMap(map: Record<string, ContentRecord>): Promise<void> {
  await chrome.storage.local.set({ [PERF_KEY]: map })
}

export async function loadPerf(): Promise<ContentRecord[]> {
  const map = await readMap()
  return Object.values(map).sort((a, b) => b.createdAt - a.createdAt)
}

/**
 * 发布完成后入账
 *
 * 只收「成功且拿到链接」的平台；链接会先分类，草稿/编辑器地址照样记录，
 * 但 `urlKind` 标出来，聚合时不计入效果分母。
 */
export function recordPublish(input: {
  syncId: string
  title: string
  topic?: string
  results: PublishResultLike[]
}): Promise<ContentRecord | null> {
  return serial(async () => {
    const targets: PublishTarget[] = input.results
      .filter(r => r.success && r.postUrl)
      .map(r => ({
        contentId: input.syncId,
        syncId: input.syncId,
        platform: r.platform,
        postId: r.postId,
        postUrl: r.postUrl as string,
        urlKind: classifyUrl(r.postUrl, r.draftOnly),
        publishedAt: r.timestamp || Date.now(),
        code: buildTrackingCode(input.syncId, r.platform),
      }))

    if (!targets.length) return null

    const map = await readMap()
    const existing = map[input.syncId]
    const merged = new Map<string, PublishTarget>()
    for (const t of existing?.targets || []) merged.set(t.platform, t)
    for (const t of targets) merged.set(t.platform, t)

    const record: ContentRecord = {
      contentId: input.syncId,
      title: input.title || existing?.title || '未命名内容',
      topic: input.topic ?? existing?.topic,
      createdAt: existing?.createdAt || Date.now(),
      targets: [...merged.values()],
      latest: existing?.latest || {},
      trend: existing?.trend || {},
    }

    map[input.syncId] = record

    // 超出上限时丢最旧的，但保留有询盘对应的记录由调用方决定，这里只按时间裁剪
    const entries = Object.values(map).sort((a, b) => b.createdAt - a.createdAt)
    const trimmed: Record<string, ContentRecord> = {}
    for (const item of entries.slice(0, MAX_RECORDS)) trimmed[item.contentId] = item

    await writeMap(trimmed)
    return record
  })
}

/** 写入一次指标快照（同时维护最新值与趋势序列） */
export function upsertSnapshot(
  contentId: string,
  platform: string,
  snapshot: MetricsSnapshot,
): Promise<void> {
  return serial(async () => {
    const map = await readMap()
    const record = map[contentId]
    if (!record) return

    record.latest = { ...record.latest, [platform]: snapshot }
    const series = [...(record.trend[platform] || []), snapshot]
      .sort((a, b) => a.at - b.at)
      .slice(-MAX_TREND_POINTS)
    record.trend = { ...record.trend, [platform]: series }

    map[contentId] = record
    await writeMap(map)
  })
}

export function updateTopic(contentId: string, topic: string): Promise<void> {
  return serial(async () => {
    const map = await readMap()
    const record = map[contentId]
    if (!record) return
    map[contentId] = { ...record, topic: topic.trim() || undefined }
    await writeMap(map)
  })
}

export function removeRecord(contentId: string): Promise<void> {
  return serial(async () => {
    const map = await readMap()
    delete map[contentId]
    await writeMap(map)
  })
}

export async function loadInquiries(): Promise<Inquiry[]> {
  const raw = await chrome.storage.local.get(INQUIRY_KEY)
  const list = (raw[INQUIRY_KEY] as Inquiry[]) || []
  return [...list].sort((a, b) => b.at - a.at)
}

export function addInquiry(
  input: Omit<Inquiry, 'id' | 'at' | 'stage'> & { stage?: Inquiry['stage']; at?: number },
): Promise<Inquiry> {
  return serial(async () => {
    const raw = await chrome.storage.local.get(INQUIRY_KEY)
    const list = (raw[INQUIRY_KEY] as Inquiry[]) || []
    const inquiry: Inquiry = {
      ...input,
      id: `inq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      at: input.at || Date.now(),
      stage: input.stage || 'new',
    }
    const next = [inquiry, ...list].slice(0, MAX_INQUIRIES)
    await chrome.storage.local.set({ [INQUIRY_KEY]: next })
    return inquiry
  })
}

export function updateInquiry(id: string, patch: Partial<Inquiry>): Promise<void> {
  return serial(async () => {
    const raw = await chrome.storage.local.get(INQUIRY_KEY)
    const list = (raw[INQUIRY_KEY] as Inquiry[]) || []
    await chrome.storage.local.set({
      [INQUIRY_KEY]: list.map(item => (item.id === id ? { ...item, ...patch, id: item.id } : item)),
    })
  })
}

export function removeInquiry(id: string): Promise<void> {
  return serial(async () => {
    const raw = await chrome.storage.local.get(INQUIRY_KEY)
    const list = (raw[INQUIRY_KEY] as Inquiry[]) || []
    await chrome.storage.local.set({ [INQUIRY_KEY]: list.filter(item => item.id !== id) })
  })
}

export async function loadRounds(): Promise<ReviewRound[]> {
  const raw = await chrome.storage.local.get(ROUND_KEY)
  const list = (raw[ROUND_KEY] as ReviewRound[]) || []
  return [...list].sort((a, b) => b.createdAt - a.createdAt)
}

export function addRound(round: ReviewRound): Promise<void> {
  return serial(async () => {
    const raw = await chrome.storage.local.get(ROUND_KEY)
    const list = (raw[ROUND_KEY] as ReviewRound[]) || []
    await chrome.storage.local.set({ [ROUND_KEY]: [round, ...list].slice(0, 50) })
  })
}

/** 清掉示例数据（demo 标记的记录与挂在它们上面的询盘） */
export function clearDemo(): Promise<void> {
  return serial(async () => {
    const map = await readMap()
    const demoIds = new Set(
      Object.values(map)
        .filter(r => r.demo)
        .map(r => r.contentId),
    )
    for (const id of demoIds) delete map[id]
    await writeMap(map)

    const raw = await chrome.storage.local.get(INQUIRY_KEY)
    const list = (raw[INQUIRY_KEY] as Inquiry[]) || []
    await chrome.storage.local.set({
      [INQUIRY_KEY]: list.filter(i => !i.contentId || !demoIds.has(i.contentId)),
    })
  })
}

export async function exportInsights(): Promise<string> {
  const [perf, inquiries, rounds] = await Promise.all([loadPerf(), loadInquiries(), loadRounds()])
  return JSON.stringify({ exportedAt: Date.now(), version: 1, perf, inquiries, rounds }, null, 2)
}
