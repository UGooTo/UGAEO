import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (p: string) => readFileSync(p, 'utf8')

/**
 * 导航命名与字号口径的守卫
 *
 * 这几处是产品侧明确定过的（2026-12-03），改回来会直接体现在界面上，
 * 但类型检查和业务测试都发现不了，所以用源码断言锁住。
 */
describe('控制台导航命名', () => {
  const layout = read('src/console/components/Layout.tsx')

  it('五个一级菜单按定稿文案命名', () => {
    expect(layout).toContain("label: '同步·发布'")
    expect(layout).toContain("label: '平台账号'")
    expect(layout).toContain("label: '任务记录'")
    expect(layout).toContain("label: '效果闭环'")
    expect(layout).toContain("label: '全系自检'")
  })

  it('旧的短名不再出现在导航里', () => {
    expect(layout).not.toContain("label: '同步',")
    expect(layout).not.toContain("label: '账号',")
    expect(layout).not.toContain("label: '记录',")
    expect(layout).not.toContain("label: '效果',")
    expect(layout).not.toContain("label: '自检',")
  })

  it('导航文字加粗', () => {
    expect(layout).toMatch(/text-sm font-semibold transition-colors/)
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

describe('同步页的视频发布栏目', () => {
  const picker = read('src/console/components/PlatformPicker.tsx')

  it('视频平台单列一栏，且在词条平台之前', () => {
    expect(picker).toContain('视频发布')
    expect(picker.indexOf('视频发布')).toBeLessThan(picker.indexOf('词条平台 · 只能存草稿'))
  })

  it('只登记、不代上传，避免误以为能一键发视频', () => {
    expect(picker).toContain('当前版本只做登记与跳转，不代上传')
  })
})

describe('弹窗账号分区口径', () => {
  const page = read('src/popup/pages/Accounts.tsx')

  it('四类分区齐全，自建站点留在最下面', () => {
    expect(page).toContain('已登录 · ')
    expect(page).toContain('未登录 · ')
    expect(page).toContain('无需登录 · ')
    expect(page).toContain('无适配 · ')
    // 自建站点区（列表底部那块）在四类分组之后
    expect(page.indexOf('PlatformGroups platforms')).toBeLessThan(
      page.indexOf('uppercase tracking-wider">自建站点'),
    )
  })

  it('无需登录不含在已登录里，也不催人登录', () => {
    expect(page).toContain("p.authMode !== 'public'")
    expect(page).toContain("p.authMode === 'public'")
  })
})
