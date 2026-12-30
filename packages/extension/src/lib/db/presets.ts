/**
 * 平台推荐组（v4 M4）
 * - 内置组首次自动写入，可改成员/排序但不可删；
 * - platformPrefs/main 记录用户收纳的平台与默认推荐组。
 */
import type { ContentType } from '@ugaeo/core'
import { dbGet, dbGetAll, dbPut, dbDelete, serialWrite } from './db'

export interface PlatformPreset {
  id: string
  name: string
  platformIds: string[]
  contentTypes: ContentType[]
  builtin?: boolean
  order: number
  defaultSelected?: boolean
}

export interface PlatformPrefs {
  id: 'main'
  hiddenPlatformIds: string[]
  recommendedPresetId?: string
}

export const BUILTIN_PRESETS: PlatformPreset[] = [
  {
    id: 'builtin:article',
    name: '长文主力',
    platformIds: ['weixin', 'zhihu', 'toutiao', 'baijiahao', 'csdn', 'juejin', 'cnblogs', 'jianshu'],
    contentTypes: ['article'],
    builtin: true,
    order: 0,
    defaultSelected: true,
  },
  {
    id: 'builtin:imagetext',
    name: '图文卡片',
    platformIds: ['xiaohongshu', 'douyin-graphic', 'weibo'],
    contentTypes: ['imagetext'],
    builtin: true,
    order: 1,
  },
  {
    id: 'builtin:all',
    name: '全部已登录',
    platformIds: [],
    contentTypes: ['article', 'imagetext'],
    builtin: true,
    order: 2,
  },
]

const PREFS_ID = 'main'

export async function ensureBuiltinPresets(): Promise<void> {
  const existing = await dbGetAll<PlatformPreset>('platformPresets')
  if (existing.some(p => p.builtin)) return
  for (const preset of BUILTIN_PRESETS) await dbPut('platformPresets', preset)
  const prefs = await dbGet<PlatformPrefs>('platformPrefs', PREFS_ID)
  if (!prefs) {
    await dbPut('platformPrefs', { id: PREFS_ID, hiddenPlatformIds: [], recommendedPresetId: 'builtin:article' } satisfies PlatformPrefs)
  }
}

export async function listPresets(): Promise<PlatformPreset[]> {
  await ensureBuiltinPresets()
  const all = await dbGetAll<PlatformPreset>('platformPresets')
  return all.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

export async function getPlatformPrefs(): Promise<PlatformPrefs> {
  await ensureBuiltinPresets()
  return (
    (await dbGet<PlatformPrefs>('platformPrefs', PREFS_ID)) || {
      id: PREFS_ID,
      hiddenPlatformIds: [],
      recommendedPresetId: 'builtin:article',
    }
  )
}

export function savePreset(preset: PlatformPreset): Promise<void> {
  return serialWrite(() => dbPut('platformPresets', preset))
}

export function removePreset(id: string): Promise<void> {
  return serialWrite(() => dbDelete('platformPresets', id))
}

export function savePlatformPrefs(prefs: PlatformPrefs): Promise<void> {
  return serialWrite(() => dbPut('platformPrefs', { ...prefs, id: PREFS_ID }))
}

/** 计算某个内容形态默认勾选的平台（按推荐组 + 收纳过滤 + 已登录过滤） */
export function resolvePresetPlatforms(
  presets: PlatformPreset[],
  prefs: PlatformPrefs,
  allAuthedIds: string[],
  type: ContentType
): { preset: PlatformPreset | null; platformIds: string[] } {
  const hidden = new Set(prefs.hiddenPlatformIds)
  const preferred = presets.find(p => p.id === prefs.recommendedPresetId) || null
  const preset =
    preferred && preferred.contentTypes.includes(type)
      ? preferred
      : presets.find(p => p.builtin && p.contentTypes.includes(type)) || null
  if (!preset) return { preset: null, platformIds: [] }
  const base = preset.id === 'builtin:all' ? allAuthedIds : preset.platformIds
  const authed = new Set(allAuthedIds)
  return {
    preset,
    platformIds: base.filter(id => !hidden.has(id) && (authed.has(id) || preset.id !== 'builtin:all')),
  }
}
