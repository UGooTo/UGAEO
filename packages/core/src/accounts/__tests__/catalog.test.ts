import { describe, expect, it } from 'vitest'
import {
  CATALOG_PLATFORM_COUNT,
  PLATFORM_CATALOG,
  PLATFORM_DISPLAY_ORDER,
  VIDEO_PLATFORM_COUNT,
  catalogConsistencyIssues,
  getCatalogEntry,
  getPlatformIntro,
  isAdaptedPlatform,
  listRegistryPlatforms,
  listVideoPlatforms,
  platformDisplayOrder,
} from '../catalog'
import { buildSlotCode, defaultDailyQuota, parseSlotCode, sortSlots, type AccountSlot } from '../slot'
import { resolveAccountCategory, resolveCapabilityTier } from '../view'

describe('平台目录口径', () => {
  it('51 个平台主体：39 已适配 + 12 仅登记（补齐阿里云/少数派/抖音图文/搜狐焦点）', () => {
    expect(CATALOG_PLATFORM_COUNT).toBe(51)
    const adapted = Object.values(PLATFORM_CATALOG).filter(p => p.adapted)
    expect(adapted).toHaveLength(39)
    expect(listRegistryPlatforms()).toHaveLength(12)
  })

  it('仅登记的平台全部是视频形态（一点号等四家已补上适配器）', () => {
    for (const entry of listRegistryPlatforms()) {
      expect(entry.contentType, `${entry.id} 不是视频，却还挂在仅登记里`).toBe('video')
    }
  })

  it('按用户决定排除蜂网、汽车三兄弟与海外四家', () => {
    for (const id of [
      'fengwang',
      'dongchehao',
      'chejiahao',
      'yichehao',
      'youtube',
      'tiktok',
      'facebook',
      'instagram',
    ]) {
      expect(getCatalogEntry(id)).toBeUndefined()
    }
  })

  it('已适配条目都能在 PLATFORM_PROFILES 找到，且没有视频形态混进来', () => {
    expect(catalogConsistencyIssues()).toEqual([])
  })

  it('已适配平台的目录形态与 profile 的 kind 一致，避免两套口径打架', () => {
    for (const entry of Object.values(PLATFORM_CATALOG)) {
      if (!entry.adapted) continue
      expect(resolveAccountCategory({ id: entry.id })).toBe(entry.contentType === 'form' ? 'manual' : entry.contentType)
    }
  })

  it('未适配平台按目录形态归类，不会被兜底成图文', () => {
    for (const entry of listRegistryPlatforms()) {
      const expected = entry.contentType === 'video' ? 'video' : entry.contentType
      expect(resolveAccountCategory({ id: entry.id, adapted: false })).toBe(expected)
    }
    expect(resolveAccountCategory({ id: 'yidian', adapted: false })).toBe('news')
    expect(resolveAccountCategory({ id: 'douyin', adapted: false })).toBe('video')
  })

  it('视频形态的平台全部是未适配（只做资产登记）', () => {
    const videos = Object.values(PLATFORM_CATALOG).filter(p => p.contentType === 'video')
    expect(videos.length).toBeGreaterThan(0)
    for (const v of videos) expect(v.adapted).toBe(false)
  })

  it('isAdaptedPlatform 对目录外 id 返回 false', () => {
    expect(isAdaptedPlatform('zhihu')).toBe(true)
    expect(isAdaptedPlatform('douyin')).toBe(false)
    expect(isAdaptedPlatform('unknown-platform')).toBe(false)
  })
})

describe('平台账号页展示口径', () => {
  it('每个平台都有 10 字左右的定位说明', () => {
    for (const id of Object.keys(PLATFORM_CATALOG)) {
      const intro = getPlatformIntro(id)
      expect(intro.length, `${id} 缺定位说明`).toBeGreaterThanOrEqual(4)
      expect(intro.length, `${id} 定位说明过长`).toBeLessThanOrEqual(14)
    }
    expect(getPlatformIntro('zhihu')).toBe('中文问答原创内容平台')
    expect(getPlatformIntro('unknown-platform')).toBe('')
  })

  it('展示顺序：热门主流在前，行业专属与长尾在后，且覆盖全部平台', () => {
    expect([...PLATFORM_DISPLAY_ORDER].sort()).toEqual(Object.keys(PLATFORM_CATALOG).sort())
    expect(new Set(PLATFORM_DISPLAY_ORDER).size).toBe(PLATFORM_DISPLAY_ORDER.length)
    expect(platformDisplayOrder('zhihu')).toBeLessThan(platformDisplayOrder('juejin'))
    expect(platformDisplayOrder('juejin')).toBeLessThan(platformDisplayOrder('dewu'))
    expect(platformDisplayOrder('dewu')).toBeLessThan(platformDisplayOrder('yidian'))
    expect(platformDisplayOrder('yidian')).toBeLessThan(platformDisplayOrder('taobao-guanghe'))
    expect(platformDisplayOrder('unknown-platform')).toBe(Number.MAX_SAFE_INTEGER)
  })
})

describe('视频发布清单', () => {
  it('14 个：12 个视频形态 + 小红书 / 哔哩哔哩两个图文带视频', () => {
    const list = listVideoPlatforms()
    expect(VIDEO_PLATFORM_COUNT).toBe(14)
    expect(list).toHaveLength(14)
    const ids = list.map(p => p.id)
    expect(ids).toContain('douyin')
    expect(ids).toContain('xiaohongshu')
    expect(ids).toContain('bilibili')
    // 小红书 / 哔哩哔哩是已适配的，排最前面
    expect(ids.slice(0, 2)).toEqual(['xiaohongshu', 'bilibili'])
  })

  it('视频清单里没有任何「能发视频」的假承诺：未适配的都没 adapter', () => {
    for (const p of listVideoPlatforms()) {
      if (p.contentType === 'video') expect(p.adapted).toBe(false)
    }
  })
})

describe('视频平台在账号台账里的表达', () => {
  it('抖音归到视频目录，能力档是 L4 仅登记', () => {
    const douyin = { id: 'douyin', name: '抖音', adapted: false }
    expect(resolveAccountCategory(douyin)).toBe('video')
    expect(resolveCapabilityTier(douyin)).toBe('L4')
  })

  it('已适配平台不受目录影响，仍按发布层级推导', () => {
    expect(resolveCapabilityTier({ id: 'zhihu', capabilities: ['publish'] })).toBe('L1')
    expect(resolveCapabilityTier({ id: 'weixin', capabilities: ['draft'] })).toBe('L2')
    expect(resolveCapabilityTier({ id: 'kuaidong', noEditor: true })).toBe('L3')
  })
})

describe('账号位编码', () => {
  it('组装与解析可往返', () => {
    const code = buildSlotCode({ brand: 'ugooto', platformId: 'xiaohongshu', role: 'business', seq: 1 })
    expect(code).toBe('ugooto.xiaohongshu.business.01')
    expect(parseSlotCode(code)).toEqual({
      brand: 'ugooto',
      platformId: 'xiaohongshu',
      role: 'business',
      seq: 1,
    })
  })

  it('序号两位补零，超过两位也照常解析', () => {
    expect(buildSlotCode({ brand: 'qy01', platformId: 'zhihu', role: 'creative', seq: 9 })).toBe(
      'qy01.zhihu.creative.09',
    )
    expect(parseSlotCode('qy01.zhihu.creative.12')?.seq).toBe(12)
  })

  it('非法输入直接抛错，脏数据进不了台账', () => {
    expect(() => buildSlotCode({ brand: 'Ugo Oto', platformId: 'zhihu', role: 'creative', seq: 1 })).toThrow()
    expect(() => buildSlotCode({ brand: 'ugooto', platformId: 'zhihu', role: 'creative', seq: 0 })).toThrow()
    expect(() => buildSlotCode({ brand: 'ugooto', platformId: 'zhihu', role: 'creative', seq: 100 })).toThrow()
  })

  it('解析非法编码返回 null 而不抛错', () => {
    expect(parseSlotCode('ugooto.zhihu')).toBeNull()
    expect(parseSlotCode('ugooto.zhihu.creative.00')).toBeNull()
    expect(parseSlotCode('')).toBeNull()
  })

  it('日配额按能力层给默认值，仅登记为 0', () => {
    expect(defaultDailyQuota('L1')).toBe(3)
    expect(defaultDailyQuota('L2')).toBe(2)
    expect(defaultDailyQuota('L3')).toBe(1)
    expect(defaultDailyQuota('L4')).toBe(0)
  })

  it('同平台多账号位按平台、角色、序号排序', () => {
    const slots: AccountSlot[] = [
      { code: 'b.zhihu.creative.02', brand: 'b', platformId: 'zhihu', role: 'creative', seq: 2, dailyQuota: 3, enabled: true },
      { code: 'b.xiaohongshu.dm.01', brand: 'b', platformId: 'xiaohongshu', role: 'dm', seq: 1, dailyQuota: 3, enabled: true },
      { code: 'b.zhihu.creative.01', brand: 'b', platformId: 'zhihu', role: 'creative', seq: 1, dailyQuota: 3, enabled: true },
    ]
    expect(sortSlots(slots).map(s => s.code)).toEqual([
      'b.xiaohongshu.dm.01',
      'b.zhihu.creative.01',
      'b.zhihu.creative.02',
    ])
  })
})
