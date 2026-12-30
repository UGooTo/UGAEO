/**
 * 偏好样本（M6）
 *
 * 记录「AI 原稿 → 用户最终稿」与「AI 建议修复是否被采纳」，
 * 只用于本地分析与经验沉淀，不训练模型；上限 500 条，超出清理最旧。
 */
import type { PreferenceSample } from '@ugaeo/core'
import { dbDelete, dbGetAll, dbPut, serialWrite } from '../db/db'

export const MAX_PREFERENCE_SAMPLES = 500

export async function recordPreferenceSample(input: {
  taskType: string
  projectId?: string
  original: string
  final: string
  accepted: boolean
  now?: number
}): Promise<PreferenceSample> {
  const now = input.now ?? Date.now()
  const sample: PreferenceSample = {
    id: `pref-${now}-${Math.random().toString(36).slice(2, 8)}`,
    taskType: input.taskType,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    original: (input.original || '').slice(0, 4000),
    final: (input.final || '').slice(0, 4000),
    accepted: input.accepted,
    createdAt: now,
  }
  const all = await dbGetAll<PreferenceSample>('preferenceSamples')
  const overflow = all.length >= MAX_PREFERENCE_SAMPLES ? [...all].sort((a, b) => a.createdAt - b.createdAt).slice(0, all.length - MAX_PREFERENCE_SAMPLES + 1) : []
  await serialWrite(async () => {
    await dbPut('preferenceSamples', sample)
    for (const old of overflow) await dbDelete('preferenceSamples', old.id)
  })
  return sample
}

export async function listPreferenceSamples(): Promise<PreferenceSample[]> {
  return (await dbGetAll<PreferenceSample>('preferenceSamples')).sort((a, b) => b.createdAt - a.createdAt)
}
