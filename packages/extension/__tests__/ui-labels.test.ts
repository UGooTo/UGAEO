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

  it('六个一级菜单按定稿文案命名（前三个不动）', () => {
    expect(layout).toContain("label: '概览'")
    expect(layout).toContain("label: 'AI 对话'")
    expect(layout).toContain("label: 'AI 创作'")
    expect(layout).toContain("label: '发布'")
    expect(layout).toContain("label: '账号'")
    expect(layout).toContain("label: '记录'")
    expect(layout).toContain("label: '归因'")
    expect(layout).toContain("label: '异常'")
    expect(layout).toContain("label: '自检'")
  })

  it('上一版的长名不再出现', () => {
    for (const old of ['同步·发布', '平台账号', '任务记录', '效果闭环', '全系自检']) {
      expect(layout).not.toContain(`label: '${old}'`)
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

describe('同步页栏目顺序', () => {
  const picker = read('src/console/components/PlatformPicker.tsx')

  it('视频发布排在词条平台与未登录之后（整页最下面）', () => {
    const video = picker.indexOf('当前版本只做登记与跳转')
    expect(video).toBeGreaterThan(0)
    expect(video).toBeGreaterThan(picker.indexOf('词条平台 · 只能存草稿'))
    // 「去登录」只出现在未登录区块，最后一个之后才是视频栏目
    expect(video).toBeGreaterThan(picker.lastIndexOf('去登录'))
  })

  it('视频只做登记与跳转，不代上传', () => {
    expect(picker).toContain('当前版本只做登记与跳转，不代上传')
  })

  it('视频卡片用浅绿跳转按钮，不用灰色裸图标', () => {
    expect(picker).toContain('bg-emerald-50 text-emerald-600')
    expect(picker).toContain('ArrowUpRight')
  })

  it('批量勾选下拉：默认项在最前，然后是接口直发与 AI 自动发布', () => {
    const order = ["label: '全部（存草稿）'", "label: '接口可直发'", "label: 'AI 自动发布'"].map(k =>
      picker.indexOf(k),
    )
    expect(order.every(i => i > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(picker).toContain('isDefault: true')
  })

  it('形态筛选是三个按钮，不再是下拉', () => {
    expect(picker).toContain("{ key: 'all' as const, label: '综合' }")
    expect(picker).toContain("{ key: 'graphic' as const, label: '图文' }")
    expect(picker).toContain("{ key: 'news' as const, label: '资讯' }")
    expect(picker).not.toContain('<option value="all">全部平台</option>')
  })

  it('「待接入」条已并入目标平台，不再单独出现', () => {
    expect(picker).not.toContain('待接入 · 仅登记')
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
