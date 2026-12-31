/**
 * AI 选题 / 内容拆解结果的解析与清洗（纯函数，失败返回空数组 / null）
 */
import { extractJSON } from '../ai/client'
import type { ViralExtractTemplate, ViralTopicIdea } from './types'

function text(value: unknown, max = 120): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function parseViralTopics(raw: string): ViralTopicIdea[] {
  const json = extractJSON<Record<string, unknown> | unknown[]>(raw)
  if (!json) return []
  const list = Array.isArray(json)
    ? json
    : Array.isArray((json as Record<string, unknown>).ideas)
      ? ((json as Record<string, unknown>).ideas as unknown[])
      : []
  const out: ViralTopicIdea[] = []
  const seen = new Set<string>()
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const title = text(record.title, 60)
    const angle = text(record.angle, 120)
    if (!title || !angle || seen.has(title)) continue
    seen.add(title)
    const audience = text(record.audience, 40)
    const platform = text(record.platform, 24)
    const reason = text(record.reason, 120)
    out.push({
      title,
      angle,
      ...(audience ? { audience } : {}),
      ...(platform ? { platform } : {}),
      ...(reason ? { reason } : {}),
    })
    if (out.length >= 8) break
  }
  return out
}

export function parseViralExtract(raw: string): ViralExtractTemplate[] {
  const json = extractJSON<Record<string, unknown> | unknown[]>(raw)
  if (!json) return []
  const list = Array.isArray(json)
    ? json
    : Array.isArray((json as Record<string, unknown>).templates)
      ? ((json as Record<string, unknown>).templates as unknown[])
      : []
  const out: ViralExtractTemplate[] = []
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const kind = record.kind === 'structure' || record.kind === 'title' ? record.kind : null
    const name = text(record.name, 24)
    const formula = text(record.formula, 400)
    if (!kind || !name || !formula) continue
    const example = text(record.example, 160)
    const description = text(record.description, 120)
    out.push({
      kind,
      name,
      formula,
      ...(example ? { example } : {}),
      ...(description ? { description } : {}),
    })
    if (out.length >= 4) break
  }
  return out
}
