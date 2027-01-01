import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (p: string) => readFileSync(p, 'utf8')

/**
 * 导航命名与字号口径的守卫
 *
 * 这几处是产品侧明确定过的（2026-12-04 第二次定稿），改回来会直接体现在界面上，
 * 但类型检查和业务测试都发现不了，所以用源码断言锁住。
 */
describe('控制台导航命名', () => {
  const layout = read('src/console/components/Layout.tsx')
  const nav = read('src/console/lib/nav.ts')

  it('五个一级菜单按 v4 定稿文案命名（创作入口显示为「去创作」）', () => {
    for (const label of ['去创作', '知识库', '发布', '增长', '设置']) {
      expect(nav).toContain(`label: '${label}'`)
    }
  })

  it('总控台排在最上面，位于去创作之前', () => {
    expect(nav).toContain("label: '总控台'")
    expect(nav.indexOf("label: '总控台'")).toBeGreaterThan(0)
    expect(nav.indexOf("label: '总控台'")).toBeLessThan(nav.indexOf("label: '去创作'"))
    expect(nav).toContain("to: '/workspace'")
  })

  it('《一分钟上手操作指南》在 AI 能力卡下方、登录状态卡上方，并提示可点击展开', () => {
    const guideIndex = layout.indexOf('<QuickStartGuide')
    expect(guideIndex).toBeGreaterThan(layout.indexOf('<AIStatusCard'))
    expect(guideIndex).toBeLessThan(layout.indexOf('>登录状态</span>'))
    const guide = read('src/console/components/QuickStartGuide.tsx')
    expect(guide).toContain('点击展开')
    expect(guide).toContain('uga-sidebar-card')
  })

  it('创作页接受总控台带入的形态与主题参数', () => {
    const workspace = read('src/console/pages/Workspace.tsx')
    expect(workspace).toContain("searchParams.get('mode') === 'imagetext'")
    expect(workspace).toContain("searchParams.get('topic')")
  })

  it('旧版九项菜单与旧长名不再出现在导航里', () => {
    for (const old of [
      '概览', 'AI 对话', 'AI 创作', '账号', '记录', '归因', '异常', '自检',
      '同步·发布', '平台账号', '任务记录', '效果闭环', '全系自检',
    ]) {
      expect(nav).not.toContain(`label: '${old}'`)
    }
  })

  it('导航文字不加粗', () => {
    const start = layout.indexOf('rounded-lg px-3 py-2 text-sm transition-colors')
    expect(start).toBeGreaterThan(0)
    const navClass = layout.slice(start, start + 120)
    expect(navClass).not.toContain('font-semibold')
    expect(navClass).not.toContain('font-medium')
  })
})

describe('控制台字号整体 +1', () => {
  const css = read('src/console/styles.css')

  it('11 号抬到 12 号、12 号抬到 13 号', () => {
    expect(css).toContain('#root .text-\\[11px\\] { font-size: 12px; }')
    expect(css).toContain('#root .text-\\[10\\.5px\\] { font-size: 11.5px; }')
    expect(css).toContain('#root .text-xs { font-size: 13px; }')
    expect(css).toContain('#root .text-sm { font-size: 15px; }')
  })

  it('只作用在 #root，扩展弹窗不受影响', () => {
    // 除注释外，规则都必须带 #root 前缀
    const rules = css.split('\n').filter(line => /font-size:\s*\d/.test(line))
    expect(rules.length).toBeGreaterThan(10)
    for (const rule of rules) expect(rule.trim().startsWith('#root')).toBe(true)
  })
})

describe('弹窗账号分区口径', () => {
  const page = read('src/popup/pages/Accounts.tsx')

  it('三类分区齐全，自建站点留在最下面', () => {
    expect(page).toContain('已登录 · ')
    expect(page).toContain('未登录 · ')
    expect(page).toContain('无需登录 · ')
    expect(page.indexOf('PlatformGroups platforms')).toBeLessThan(
      page.indexOf('uppercase tracking-wider">自建站点'),
    )
  })

  it('「无适配」分区已去掉', () => {
    expect(page).not.toContain('无适配 · ')
    expect(page).not.toContain('RegistryRow')
  })

  it('无需登录不含在已登录里，也不催人登录', () => {
    expect(page).toContain("p.authMode !== 'public'")
    expect(page).toContain("p.authMode === 'public'")
  })
})
