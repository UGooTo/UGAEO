import { describe, expect, it } from 'vitest'
import {
  IMAGE_TEXT_STYLE_PRESETS,
  checkImageText,
  getImageTextStylePreset,
  imageTextPrompt,
  imageTextScore,
  inferPageType,
  normalizeImageTextDraft,
  parseImageText,
  resolvePageShape,
  type ImageTextDraft,
} from '../imagetext'

describe('图文风格预设（v5.3）', () => {
  it('内置 6 套风格，id 唯一，名称沿用旧 style 文案', () => {
    expect(IMAGE_TEXT_STYLE_PRESETS).toHaveLength(6)
    expect(new Set(IMAGE_TEXT_STYLE_PRESETS.map(p => p.id)).size).toBe(6)
    expect(IMAGE_TEXT_STYLE_PRESETS.map(p => p.name)).toEqual([
      '清爽白底',
      '暖色手账',
      '深色杂志',
      '简约图表',
      '薄荷便签',
      '科技蓝',
    ])
    for (const preset of IMAGE_TEXT_STYLE_PRESETS) {
      expect(preset.accent).toMatch(/^#/)
      expect(preset.badgeBg).toBeTruthy()
      expect(preset.headingFont).toContain('PingFang SC')
    }
  })

  it('按 id 或中文名都能取到预设，未知值回退到第一套', () => {
    expect(getImageTextStylePreset('tech-blue').name).toBe('科技蓝')
    expect(getImageTextStylePreset('深色杂志').id).toBe('dark-magazine')
    expect(getImageTextStylePreset('不存在的风格').id).toBe('fresh-white')
    expect(getImageTextStylePreset(undefined).id).toBe('fresh-white')
  })
})

describe('旧草稿归一化', () => {
  const legacy: ImageTextDraft = {
    title: '旧图文',
    caption: '文案',
    tags: ['标签'],
    style: '深色杂志',
    updatedAt: 10,
    pages: [
      { id: 'p1', heading: '封面句', body: '解释一' },
      { id: 'p2', heading: '第二页', body: '解释二', bullets: ['- 先做这个', '再做那个'] },
      { id: 'p3', heading: '第三页', body: '解释三' },
      { id: 'p4', heading: '收尾', body: '结尾行动' },
    ],
  }

  it('按位置补页型：首页 cover、末页 summary、中间 content；有 bullets 推断 list', () => {
    const normalized = normalizeImageTextDraft(legacy)
    expect(normalized.pages.map(p => p.type)).toEqual(['cover', 'content', 'content', 'summary'])
    expect(normalized.pages[0].layout).toBe('cover-hero')
    expect(normalized.pages[1].layout).toBe('list')
    expect(normalized.pages[1].bullets).toEqual(['先做这个', '再做那个'])
    expect(normalized.pages[2].layout).toBe('points')
    expect(normalized.pages[3].layout).toBe('summary')
  })

  it('旧数据只有中文 style 时补上 stylePresetId；titles 自动包含主标题', () => {
    const normalized = normalizeImageTextDraft(legacy)
    expect(normalized.stylePresetId).toBe('dark-magazine')
    expect(normalized.style).toBe('深色杂志')
    expect(normalized.titles).toEqual(['旧图文'])
    expect(normalized.pages[0].id).toBe('p1')
  })

  it('只有 2 页时不存在总结页；归一化幂等', () => {
    const two: ImageTextDraft = {
      title: '两页',
      caption: '',
      tags: [],
      style: '清爽白底',
      updatedAt: 1,
      pages: [
        { id: 'p1', heading: '封面', body: '' },
        { id: 'p2', heading: '内容', body: '' },
      ],
    }
    const once = normalizeImageTextDraft(two)
    expect(once.pages.map(p => p.type)).toEqual(['cover', 'content'])
    const twice = normalizeImageTextDraft(once)
    expect(twice.pages).toEqual(once.pages)
    expect(twice.stylePresetId).toBe('fresh-white')
  })

  it('单页 / 页型与版式冲突时自动纠正；非法 bullets 被清理', () => {
    expect(inferPageType(0, 1)).toBe('cover')
    expect(inferPageType(1, 3, 'summary')).toBe('summary')
    const shaped = resolvePageShape(
      { id: 'p1', type: 'cover', layout: 'list', heading: 'H', body: '', bullets: ['- a', 'a', '', 'b', 'c', 'd'] },
      0,
      2
    )
    expect(shaped.layout).toBe('cover-hero')
    expect(shaped.bullets).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('图文提示词与解析（v5.3）', () => {
  it('提示词要求 titles / subtitle / 页型 / 版式 / bullets', () => {
    const prompt = imageTextPrompt({ topic: '封面技巧', pages: 5, style: '科技蓝' })
    expect(prompt).toContain('总页数】5 页（含封面与总结）')
    expect(prompt).toContain('科技蓝')
    expect(prompt).toContain('"titles"')
    expect(prompt).toContain('cover-hero')
    expect(prompt).toContain('bullets')
    // 页数夹在 3~9
    expect(imageTextPrompt({ topic: 'x', pages: 99 })).toContain('总页数】9 页')
    expect(imageTextPrompt({ topic: 'x', pages: 1 })).toContain('总页数】3 页')
  })

  it('解析 titles / subtitle / 页型 / bullets，缺 type 时按位置推断', () => {
    const raw = JSON.stringify({
      title: '主标题',
      titles: ['另一个角度', '主标题', '第三个角度', '第四个应截断'],
      subtitle: '一句副标题',
      caption: '正文',
      tags: ['封面', '排版'],
      pages: [
        { type: 'cover', layout: 'cover-hero', heading: '封面标题', body: '副题', bullets: ['关键词一', '关键词二'], imagePrompt: '画面' },
        { heading: '清单页', body: '总述', bullets: ['- 要点一', '- 要点二', '- 要点三'] },
        { heading: '总结页', body: '收藏备用' },
      ],
    })
    const parsed = parseImageText(raw, '清爽白底')!
    expect(parsed.titles).toHaveLength(3)
    expect(parsed.titles?.[0]).toBe('主标题')
    expect(parsed.subtitle).toBe('一句副标题')
    expect(parsed.pages[0]).toMatchObject({ type: 'cover', layout: 'cover-hero' })
    expect(parsed.pages[1]).toMatchObject({ type: 'content', layout: 'list', bullets: ['要点一', '要点二', '要点三'] })
    expect(parsed.pages[2]).toMatchObject({ type: 'summary', layout: 'summary' })
  })

  it('旧格式输出（无 type/layout/titles）仍能解析', () => {
    const raw = JSON.stringify({
      title: '老格式',
      caption: '文案',
      tags: ['a', 'b'],
      pages: [
        { heading: '第一页', body: '解释' },
        { heading: '第二页', body: '解释' },
      ],
    })
    const parsed = parseImageText(raw, '暖色手账')!
    expect(parsed.pages).toHaveLength(2)
    expect(parsed.pages[0].type).toBe('cover')
    expect(parsed.pages[1].type).toBe('content')
    expect(parsed.titles).toBeUndefined()
  })
})

describe('图文体检升级（v5.3）', () => {
  it('清单条数不够 / 单条过长会被点名', () => {
    const draft: ImageTextDraft = {
      title: '标题',
      caption: '文案',
      tags: ['a'],
      style: '清爽白底',
      updatedAt: 1,
      pages: [
        { id: 'p1', type: 'cover', heading: '封面', body: '' },
        { id: 'p2', type: 'content', layout: 'list', heading: '清单', body: '', bullets: ['只有一条'] },
        { id: 'p3', type: 'content', layout: 'list', heading: '另一页', body: '', bullets: ['一', '这一条明显超过了十八个字的长度限制范围了需要截断一下'] },
        { id: 'p4', type: 'summary', heading: '总结', body: '' },
      ],
    }
    const check = checkImageText(draft).find(item => item.id === 'bullets')!
    expect(check.ok).toBe(false)
    expect(check.detail).toContain('2')
    expect(check.detail).toContain('3')
  })

  it('重复标题被点名；缺总结页在 3 页以上才提示', () => {
    const draft: ImageTextDraft = {
      title: '标题',
      caption: '文案',
      tags: ['a'],
      style: '清爽白底',
      updatedAt: 1,
      pages: [
        { id: 'p1', type: 'cover', heading: '同一个观点', body: '' },
        { id: 'p2', type: 'content', heading: '同一个观点', body: '' },
        { id: 'p3', type: 'content', heading: '另一个观点', body: '' },
      ],
    }
    const checks = checkImageText(draft)
    expect(checks.find(item => item.id === 'repeat')!.ok).toBe(false)
    expect(checks.find(item => item.id === 'repeat')!.detail).toContain('2')
    expect(checks.find(item => item.id === 'summary')!.ok).toBe(false)
    expect(checks.find(item => item.id === 'cover')!.ok).toBe(true)
  })

  it('结构化草稿仍能拿高分', () => {
    const draft: ImageTextDraft = {
      title: '三步搞定封面',
      caption: '先说结论：封面比排版重要。' + '再多写一些让人看得懂的解释文字。'.repeat(4) + '收藏备用，你会怎么选？',
      tags: ['封面', '排版', '小红书', '设计'],
      style: '科技蓝',
      stylePresetId: 'tech-blue',
      updatedAt: 1,
      pages: [
        { id: 'p1', type: 'cover', layout: 'cover-hero', heading: '封面决定点击', body: '前 3 秒决定去留' },
        { id: 'p2', type: 'content', layout: 'points', heading: '一页一句', body: '别把正文搬上去' },
        { id: 'p3', type: 'content', layout: 'list', heading: '三条清单', body: '', bullets: ['一条结论一行', '用数字编号', '结尾给行动'] },
        { id: 'p4', type: 'summary', layout: 'summary', heading: '先做封面再排版', body: '收藏备用' },
      ],
    }
    const checks = checkImageText(draft)
    expect(imageTextScore(checks)).toBeGreaterThanOrEqual(90)
  })
})
