/**
 * 界面改版守卫（v2.16.0）
 * - 总控台主视觉：动态蓝色宇宙画布（鼠标移入/移动变幻）
 * - 设置 → 平台账号：状态清晰、带图标与定位说明、热门在前、显示总平台数、可点击进入站点
 * - 侧边栏上手指南：单行长条按钮
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

describe('总控台主视觉动态宇宙背景', () => {
  const hero = read('../src/console/components/CosmicHeroBackground.tsx')
  const dashboard = read('../src/console/pages/Dashboard.tsx')
  const css = read('../src/console/styles.css')

  it('Dashboard 在主视觉里挂载画布组件', () => {
    expect(dashboard).toContain("import { CosmicHeroBackground } from '../components/CosmicHeroBackground'")
    expect(dashboard).toContain('<CosmicHeroBackground />')
    expect(dashboard.indexOf('<CosmicHeroBackground />')).toBeGreaterThan(dashboard.indexOf('uga-hero'))
  })

  it('纯代码 Canvas 动画：星云/星点/流星 + 鼠标交互 + 无障碍降级', () => {
    expect(hero).toContain("getContext('2d')")
    expect(hero).toContain('requestAnimationFrame')
    expect(hero).toContain('pointermove')
    expect(hero).toContain('pointerleave')
    expect(hero).toContain('prefers-reduced-motion')
    expect(hero).toContain('ResizeObserver')
    expect(hero).toContain('devicePixelRatio')
    // 蓝色系配色（不改掉现有蓝色色系）
    expect(hero).toContain('56,189,248')
    expect(hero).toContain('59,130,246')
    expect(hero).not.toContain('framer-motion')
  })

  it('画布垫在渐变底上、文字与光晕之下，且不挡点击', () => {
    expect(css).toContain('.uga-hero > .uga-hero-cosmos')
    expect(css).toContain('pointer-events: none')
    expect(hero).toContain('aria-hidden="true"')
  })
})

describe('设置 → 平台账号改版', () => {
  const settings = read('../src/console/pages/Settings.tsx')

  it('显示总平台数量与各状态统计', () => {
    expect(settings).toContain('共 {sortedPlatforms.length} 个平台')
    expect(settings).toContain('已登录')
    expect(settings).toContain('待检测')
    expect(settings).toContain('未登录')
    expect(settings).toContain('无需登录')
    expect(settings).toContain('statusCounts')
  })

  it('状态配色：绿已登录 / 橙待检测 / 灰未登录', () => {
    expect(settings).toContain('bg-emerald-500')
    expect(settings).toContain('bg-amber-400')
    expect(settings).toContain('bg-slate-400')
    expect(settings).toContain('logged:')
    expect(settings).toContain('probe:')
    expect(settings).toContain('loggedOut:')
  })

  it('带平台图标与名称后的定位说明（来自平台目录）', () => {
    expect(settings).toContain("import { PlatformIcon } from '../../components/platform-icon'")
    expect(settings).toContain('getPlatformIntro(p.id)')
    expect(settings).toContain('（{intro}）')
  })

  it('热门到冷门排序 + 去掉 60 条截断', () => {
    expect(settings).toContain('platformDisplayOrder(a.id) - platformDisplayOrder(b.id)')
    expect(settings).not.toContain('slice(0, 60)')
  })

  it('已登录可点击进入站点；未登录「去登录」加粗蓝色', () => {
    expect(settings).toContain('openPlatformSite')
    expect(settings).toContain('进入站点')
    expect(settings).toContain('font-semibold text-primary hover:underline')
    expect(settings).toContain('clickable')
  })
})

describe('侧边栏上手指南长条按钮', () => {
  const quick = read('../src/console/components/QuickStartGuide.tsx')

  it('单行长条按钮，只写「一分钟上手操作指南」，带点击展开提示', () => {
    expect(quick).toContain('whitespace-nowrap')
    expect(quick).toContain('一分钟上手操作指南')
    expect(quick).toContain('点击展开')
    expect(quick).not.toContain('7 步跑通')
  })
})
