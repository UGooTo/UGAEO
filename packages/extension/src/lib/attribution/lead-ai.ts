/**
 * 线索 AI 抽取与落库（M5）
 *
 * 流程：粘贴文本 → 文本里找归因码 → 有 Key 时调 light 模型抽联系方式/意向（失败就用原文降级）
 * → 做归属判定（精确 / 人工 / 推断 / 未知）→ 联系方式去重 → 存 leads。
 * 只保存与整理，不自动回复、不静默丢弃重复线索。
 */
import {
  leadDedupeKey,
  normalizeEmail,
  normalizePhone,
  normalizeWechat,
  readAttributionCode,
  resolveLeadAttribution,
  type Lead,
  type LeadContact,
  type LeadStage,
} from '@ugaeo/core'
import { findLeadByDedupe, listLeads, saveLead } from '../db/leads'
import { listTouches } from '../db/metrics'
import { listProjects } from '../db/projects'

export interface ExtractLeadInput {
  text: string
  platform?: string
  projectId?: string
  channel?: Lead['channel']
  /** 关闭 AI 只保存原文（无 Key 或用户手动登记时） */
  useAI?: boolean
  now?: number
}

export interface ExtractLeadOutput {
  ok: boolean
  lead?: Lead
  duplicate?: Lead
  error?: string
  /** AI 是否真的用上了（false 表示走了原文降级） */
  aiUsed?: boolean
}

function newId(prefix: string): string {
  const anyCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  return `${prefix}-${anyCrypto?.randomUUID ? anyCrypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`}`
}

export async function extractLead(input: ExtractLeadInput): Promise<ExtractLeadOutput> {
  const text = (input.text || '').trim()
  if (!text) return { ok: false, error: '先粘贴一段咨询或评论内容' }
  const now = input.now ?? Date.now()
  const projects = await listProjects()

  let intent = ''
  let summary = ''
  let product: string | undefined
  let contact: LeadContact = {}
  let stage: LeadStage = 'new'
  let code = readAttributionCode(text)
  let aiUsed = false

  if (input.useAI !== false) {
    try {
      const project = input.projectId ? projects.find(p => p.id === input.projectId) : undefined
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: {
          type: 'leadExtract',
          text,
          projectTitle: project?.title,
          platform: input.platform,
        },
      })
      if (response?.ok && response.data) {
        const data = response.data as {
          intent?: string
          summary?: string
          product?: string
          contact?: LeadContact
          stage?: LeadStage
          code?: string
        }
        intent = data.intent || ''
        summary = data.summary || ''
        product = data.product || undefined
        const raw = data.contact || {}
        const cleaned: LeadContact = {}
        const name = (raw.name || '').trim().slice(0, 40)
        const phone = normalizePhone(raw.phone || '')
        const wechat = normalizeWechat(raw.wechat || '')
        const email = normalizeEmail(raw.email || '')
        if (name) cleaned.name = name
        if (phone) cleaned.phone = phone
        if (wechat) cleaned.wechat = wechat
        if (email) cleaned.email = email
        contact = cleaned
        if (data.stage) stage = data.stage
        if (data.code && !code) code = data.code
        aiUsed = true
      }
    } catch {
      // 走原文降级
    }
  }

  if (!intent) summary = summary || text.slice(0, 120)
  if (!intent) intent = text.slice(0, 60)

  const dedupeHash = leadDedupeKey(contact)
  if (dedupeHash) {
    const existing = await findLeadByDedupe(dedupeHash).catch(() => null)
    if (existing) {
      return { ok: true, duplicate: existing, aiUsed }
    }
  }

  const touches = await listTouches().catch(() => [])
  const attribution = resolveLeadAttribution({
    lead: { code, projectId: input.projectId, platform: input.platform, text, createdAt: now },
    targets: touches.map(t => ({ projectId: t.projectId, platform: t.platform, code: t.code, publishedAt: t.at })),
    projects: projects.map(p => ({ id: p.id, title: p.title, summary: p.summary, tags: p.tags })),
  })

  const lead: Lead = {
    id: newId('lead'),
    ...(attribution.projectId ? { projectId: attribution.projectId } : {}),
    ...(attribution.platform || input.platform ? { platform: attribution.platform || input.platform } : {}),
    channel: input.channel || 'comment',
    text: text.slice(0, 2000),
    ...(Object.keys(contact).length ? { contact } : {}),
    ...(intent ? { intent } : {}),
    ...(product ? { product } : {}),
    stage,
    ...(code ? { code } : {}),
    attribution: { method: attribution.method, confidence: attribution.confidence, reason: attribution.reason },
    ...(dedupeHash ? { dedupeHash } : {}),
    createdAt: now,
    updatedAt: now,
  }
  await saveLead(lead)
  return { ok: true, lead, aiUsed }
}

/** 修改线索状态 / 金额 / 手动改归属（改归属按人工高置信记） */
export async function patchLead(
  id: string,
  patch: Partial<Pick<Lead, 'stage' | 'amount' | 'projectId' | 'platform' | 'intent' | 'text' | 'contact'>>
): Promise<Lead | null> {
  const all = await listLeads()
  const current = all.find(item => item.id === id)
  if (!current) return null
  const next: Lead = {
    ...current,
    ...patch,
    updatedAt: Date.now(),
  }
  if ('projectId' in patch && patch.projectId !== current.projectId) {
    if (patch.projectId) {
      next.attribution = { method: 'manual', confidence: 'high', reason: '人工改归属' }
    } else {
      delete next.projectId
      next.attribution = { method: 'unknown', confidence: 'low', reason: '人工取消归属' }
    }
  }
  await saveLead(next)
  return next
}
