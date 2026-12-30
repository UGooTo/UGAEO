import 'fake-indexeddb/auto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { deleteDbForTests } from '../src/lib/db/db'
import {
  ensureBuiltinPresets,
  getPlatformPrefs,
  listPresets,
  resolvePresetPlatforms,
  savePlatformPrefs,
} from '../src/lib/db/presets'

beforeEach(async () => {
  await deleteDbForTests()
})
afterAll(async () => {
  await deleteDbForTests()
})

describe('平台推荐组', () => {
  it('首次读取自动写入内置组与默认偏好', async () => {
    await ensureBuiltinPresets()
    const presets = await listPresets()
    expect(presets.map(p => p.id)).toContain('builtin:article')
    expect(presets.map(p => p.id)).toContain('builtin:imagetext')
    const prefs = await getPlatformPrefs()
    expect(prefs.recommendedPresetId).toBe('builtin:article')
  })

  it('按内容形态解析推荐组并过滤收纳平台', async () => {
    const presets = await listPresets()
    const prefs = { id: 'main' as const, hiddenPlatformIds: ['juejin'], recommendedPresetId: 'builtin:article' }
    const article = resolvePresetPlatforms(presets, prefs, ['zhihu', 'juejin'], 'article')
    expect(article.platformIds).toContain('zhihu')
    expect(article.platformIds).not.toContain('juejin')
    const image = resolvePresetPlatforms(presets, prefs, ['xiaohongshu'], 'imagetext')
    expect(image.preset?.name).toBe('图文卡片')
    expect(image.platformIds).toContain('xiaohongshu')
  })

  it('全部已登录组只返回已登录平台', async () => {
    const presets = await listPresets()
    const prefs = { id: 'main' as const, hiddenPlatformIds: [], recommendedPresetId: 'builtin:all' }
    await savePlatformPrefs(prefs)
    const resolved = resolvePresetPlatforms(presets, prefs, ['zhihu', 'csdn'], 'article')
    expect(resolved.platformIds).toEqual(['zhihu', 'csdn'])
  })
})
