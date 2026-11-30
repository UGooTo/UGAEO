/**
 * 效果数据的控制台侧状态
 *
 * 数据本身存在 chrome.storage，这里只做「读出来 → 页面用」和「改完再读」，
 * 不缓存业务计算结果：聚合放在 core 的纯函数里，页面换了口径不会两边不一致。
 */
import { create } from 'zustand'
import type { ContentRecord, Inquiry, MetricsSnapshot, ReviewRound } from '@ugaeo/core'
import {
  addInquiry as addInquiryTo,
  clearDemo,
  exportInsights,
  loadInquiries,
  loadPerf,
  loadRounds,
  removeInquiry as removeInquiryFrom,
  removeRecord,
  updateInquiry as updateInquiryIn,
  updateTopic as updateTopicIn,
  upsertSnapshot,
} from '../../lib/insights/storage'
import { buildDemoInquiries, buildDemoPerf } from '../../lib/insights/demo'

interface InsightsState {
  perf: ContentRecord[]
  inquiries: Inquiry[]
  rounds: ReviewRound[]
  ready: boolean
  syncing: boolean
  lastError?: string
  refresh: () => Promise<void>
  syncMetrics: () => Promise<{ updated: number; skipped: number; failed: number }>
  addInquiry: (input: Omit<Inquiry, 'id' | 'at' | 'stage'> & { stage?: Inquiry['stage'] }) => Promise<void>
  setInquiryStage: (id: string, stage: Inquiry['stage']) => Promise<void>
  removeInquiry: (id: string) => Promise<void>
  saveManualMetrics: (contentId: string, platform: string, snap: Omit<MetricsSnapshot, 'source' | 'at'>) => Promise<void>
  setTopic: (contentId: string, topic: string) => Promise<void>
  removeContent: (contentId: string) => Promise<void>
  seedDemo: () => Promise<void>
  clearDemoData: () => Promise<void>
  exportJson: () => Promise<string>
}

async function writeDemo() {
  await chrome.storage.local.set({ contentPerf: buildDemoPerf(), inquiries: buildDemoInquiries() })
}

export const useInsightsStore = create<InsightsState>()((set, get) => ({
  perf: [],
  inquiries: [],
  rounds: [],
  ready: false,
  syncing: false,

  refresh: async () => {
    const [perf, inquiries, rounds] = await Promise.all([loadPerf(), loadInquiries(), loadRounds()])
    set({ perf, inquiries, rounds, ready: true })
  },

  syncMetrics: async () => {
    set({ syncing: true, lastError: undefined })
    try {
      const response = await chrome.runtime.sendMessage({ type: 'METRICS_SYNC' })
      if (!response?.ok) throw new Error(response?.error || '取数失败')
      const data = response.data as { updated: number; skipped: number; failed: unknown[] }
      await get().refresh()
      return { updated: data.updated, skipped: data.skipped, failed: data.failed?.length || 0 }
    } catch (error) {
      set({ lastError: (error as Error).message })
      throw error
    } finally {
      set({ syncing: false })
    }
  },

  addInquiry: async input => {
    await addInquiryTo(input)
    await get().refresh()
  },

  setInquiryStage: async (id, stage) => {
    await updateInquiryIn(id, { stage })
    await get().refresh()
  },

  removeInquiry: async id => {
    await removeInquiryFrom(id)
    await get().refresh()
  },

  saveManualMetrics: async (contentId, platform, snap) => {
    await upsertSnapshot(contentId, platform, { ...snap, at: Date.now(), source: 'manual' })
    await get().refresh()
  },

  setTopic: async (contentId, topic) => {
    await updateTopicIn(contentId, topic)
    await get().refresh()
  },

  removeContent: async contentId => {
    await removeRecord(contentId)
    await get().refresh()
  },

  seedDemo: async () => {
    await writeDemo()
    await get().refresh()
  },

  clearDemoData: async () => {
    await clearDemo()
    await get().refresh()
  },

  exportJson: () => exportInsights(),
}))
