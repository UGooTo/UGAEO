/**
 * 线索文本抽取（M5）
 *
 * 只做一件事：把粘贴进来的评论 / 私信 / 聊天记录变成结构化线索字段。
 * 不判断真假、不回复，抽不出来就给原文空字段让用户手填。
 */
import { extractJSON } from './client'
import { hashText } from '../knowledge/hash'
import type { LeadContact, LeadStage } from '../insights/types'

export interface LeadExtractResult {
  intent: string
  summary: string
  product?: string
  urgency: 'high' | 'medium' | 'low'
  contact: LeadContact
  stage: LeadStage
  /** 文本里出现过的归因码（#xxxxxx） */
  code?: string
}

export function leadExtractPrompt(text: string, context?: { projectTitle?: string; platform?: string }): string {
  const ctx = [
    context?.projectTitle ? `关联内容标题：${context.projectTitle}` : '',
    context?.platform ? `来源平台：${context.platform}` : '',
  ]
    .filter(Boolean)
    .join('\n')
  return `你是线索整理助手。请从下面的咨询文本里抽取联系方式与购买意向，输出 JSON。

${ctx ? `【背景】\n${ctx}\n` : ''}【咨询文本】
${text.slice(0, 2000)}

【硬性要求】
1. 只抽取文本里真实出现的信息，没出现就留空字符串，绝不猜测或补全手机号/微信号；
2. 手机号保留 11 位数字（去掉空格和横线）；微信号去掉「微信/威信/vx」等前缀；
3. urgency：明确询价、要方案、要电话为 high；一般咨询为 medium；其余 low；
4. stage 默认 "new"；文本明确说已成交用 "won"，明确不合作 "lost"；
5. 只输出 JSON，不要解释、不要代码块。

【输出格式】
{"intent":"一句话意向","summary":"30字内摘要","product":"咨询的产品或服务，没有留空","urgency":"high|medium|low","contact":{"name":"","phone":"","wechat":"","email":""},"stage":"new","code":""}`
}

function str(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function normalizePhone(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '')
  if (digits.length === 13 && digits.startsWith('86')) return digits.slice(2)
  return digits.slice(0, 20)
}

export function normalizeWechat(raw: string): string {
  return (raw || '')
    .replace(/^(微信|微信号|威信|vx|wx|wechat)\s*[:：]?\s*/i, '')
    .replace(/\s+/g, '')
    .toLowerCase()
    .slice(0, 64)
}

export function normalizeEmail(raw: string): string {
  return (raw || '').trim().toLowerCase().slice(0, 120)
}

/** 文本里的归因码：形如 #abc123（6 位小写字母数字） */
export function readAttributionCode(text: string): string | undefined {
  const match = /(?:^|[\s(（])#([0-9a-z]{6})(?=$|[\s)），,。.])/i.exec(text || '')
  if (!match) return undefined
  return match[1].toLowerCase()
}

export function parseLeadExtract(raw: string): LeadExtractResult | null {
  const json = extractJSON<Record<string, unknown>>(raw)
  if (!json || typeof json !== 'object') return null
  const contactRaw = (json.contact || {}) as Record<string, unknown>
  const contact: LeadContact = {}
  const name = str(contactRaw.name, 40)
  const phone = normalizePhone(str(contactRaw.phone, 30))
  const wechat = normalizeWechat(str(contactRaw.wechat, 60))
  const email = normalizeEmail(str(contactRaw.email, 120))
  if (name) contact.name = name
  if (phone) contact.phone = phone
  if (wechat) contact.wechat = wechat
  if (email) contact.email = email

  const urgencyRaw = str(json.urgency, 10)
  const urgency = urgencyRaw === 'high' || urgencyRaw === 'low' ? urgencyRaw : 'medium'
  const stageRaw = str(json.stage, 12)
  const stage: LeadStage = ['new', 'contacted', 'qualified', 'lost', 'won'].includes(stageRaw)
    ? (stageRaw as LeadStage)
    : 'new'
  const intent = str(json.intent, 120)
  const summary = str(json.summary, 200)
  if (!intent && !summary && Object.keys(contact).length === 0) return null

  const product = str(json.product, 80)
  const code = str(json.code, 12).toLowerCase().replace(/^#/, '') || undefined
  return {
    intent: intent || summary,
    summary: summary || intent,
    ...(product ? { product } : {}),
    urgency,
    contact,
    stage,
    ...(code ? { code } : {}),
  }
}

/**
 * 线索去重键：优先手机号，其次微信，再次邮箱；都没有返回 undefined。
 * 用确定性 hash（不存明文联系方式做键，避免索引里直接暴露）。
 */
export function leadDedupeKey(contact: LeadContact | undefined): string | undefined {
  if (!contact) return undefined
  const phone = normalizePhone(contact.phone || '')
  if (phone.length >= 7) return `p:${hashText(phone)}`
  const wechat = normalizeWechat(contact.wechat || '')
  if (wechat) return `w:${hashText(wechat)}`
  const email = normalizeEmail(contact.email || '')
  if (email) return `e:${hashText(email)}`
  return undefined
}
