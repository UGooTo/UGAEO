import { describe, expect, it } from 'vitest'
import { preflightPublish, type PreflightPlatform } from '../preflight'

const platforms: PreflightPlatform[] = [
  { id: 'zhihu', name: '知乎', isAuthenticated: true, authMode: 'cookie', homepage: 'https://zhihu.com' },
  { id: 'csdn', name: 'CSDN', isAuthenticated: false, authMode: 'cookie', homepage: 'https://csdn.net' },
  { id: 'toutiao', name: '头条号', needsProbe: true, authMode: 'cookie' },
  { id: 'xiaohongshu', name: '小红书', isAuthenticated: true, authMode: 'cookie', supportsImageText: true },
  { id: 'weibo', name: '微博', isAuthenticated: true, authMode: 'cookie', supportsImageText: false },
  { id: 'baike', name: '百科词条', isAuthenticated: true, canAutoPublish: false },
  { id: 'gov', name: '政府站', authMode: 'public', isAuthenticated: false },
]

const article = { type: 'article' as const, title: '鱼骨 AEO 怎么用', master: {} }

describe('发布预检', () => {
  it('区分可发、需登录、无能力、公共站点', () => {
    const result = preflightPublish({
      project: article,
      platforms,
      platformIds: ['zhihu', 'csdn', 'toutiao', 'baike', 'gov', 'unknown-x'],
      mode: 'publish',
      aiReady: true,
    })
    expect(result.ready.map(r => r.id)).toEqual(['zhihu', 'toutiao', 'gov'])
    expect(result.ready.find(r => r.id === 'toutiao')?.needsProbe).toBe(true)
    expect(result.manualFallback).toEqual([])
    expect(result.blocked.map(b => [b.id, b.reason])).toEqual([
      ['csdn', 'login'],
      ['baike', 'no_capability'],
      ['unknown-x', 'unknown_platform'],
    ])
    expect(result.blocked.find(b => b.id === 'csdn')?.homepage).toBe('https://csdn.net')
    expect(result.summary).toEqual({ total: 6, ready: 3, blocked: 3, auto: 3 })
  })

  it('草稿模式不自动发布，仍拦未登录与无能力平台', () => {
    const result = preflightPublish({ project: article, platforms, platformIds: ['zhihu', 'csdn'], mode: 'draft', aiReady: true })
    expect(result.ready[0]).toMatchObject({ id: 'zhihu', auto: false })
    expect(result.blocked[0].id).toBe('csdn')
    expect(result.warnings.find(w => w.id === 'ai_not_configured')).toBeUndefined()
  })

  it('发布模式 AI 未配置给警告但不拦', () => {
    const result = preflightPublish({ project: article, platforms, platformIds: ['zhihu'], mode: 'publish', aiReady: false })
    expect(result.ready).toHaveLength(1)
    expect(result.warnings).toEqual([
      expect.objectContaining({ id: 'ai_not_configured', fix: 'ai_config' }),
    ])
  })

  it('图文项目拦截不支持图文的平台，并在卡片缺失时警告', () => {
    const imageProject = {
      type: 'imagetext' as const,
      title: '三个获客真相',
      master: { imageText: { title: 'x', caption: '', tags: [], style: '清爽白底', updatedAt: 1, pages: [{ id: 'p1', heading: 'a', body: 'b' }] } as any },
    }
    const result = preflightPublish({
      project: imageProject,
      platforms,
      platformIds: ['xiaohongshu', 'weibo'],
      mode: 'publish',
      aiReady: true,
    })
    expect(result.ready.map(r => r.id)).toEqual(['xiaohongshu'])
    expect(result.blocked[0]).toMatchObject({ id: 'weibo', reason: 'image_text_unsupported' })
    expect(result.blocked[0].message).toContain('兜底')
    // v5.3C：不支持图文的平台同时进「手动上传兜底」清单（导出图片包 + 复制文案）
    expect(result.manualFallback).toEqual([
      expect.objectContaining({ id: 'weibo', name: '微博' }),
    ])
    expect(result.manualFallback[0].message).toContain('PNG 图片包')
    expect(result.warnings.find(w => w.id === 'missing_cards')?.fix).toBe('generate_cards')
  })

  it('空标题与超长标题给出可修复警告', () => {
    const empty = preflightPublish({ project: { type: 'article', title: '', master: {} }, platforms, platformIds: ['zhihu'], mode: 'draft' })
    expect(empty.warnings.some(w => w.id === 'empty_title')).toBe(true)
    const long = preflightPublish({ project: article, platforms, platformIds: ['zhihu'], mode: 'draft', titleMax: 5 })
    expect(long.warnings.find(w => w.id === 'title_too_long')?.fix).toBe('trim_title')
  })
})
