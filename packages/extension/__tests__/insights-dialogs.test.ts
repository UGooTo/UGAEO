import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * 守卫：效果页有三个弹窗（手填数据 / 询盘登记 / 归因设置），
 * 它们必须挂在「空数据」与「有数据」两个分支都能覆盖的位置。
 *
 * 曾经出过的问题：空态分支提前 return 只渲染了 Header，
 * 页面上点「归因设置」状态变了但没有弹窗组件，表现为「点了没反应」。
 */
describe('效果页弹窗挂载位置', () => {
  const src = readFileSync(resolve(__dirname, '../src/console/pages/Insights.tsx'), 'utf8')

  it('dialogs 被两个分支共同引用', () => {
    const count = src.match(/\{dialogs\}/g)?.length ?? 0
    expect(count).toBeGreaterThanOrEqual(2)
  })

  it('空态 early-return 分支里也挂了 dialogs', () => {
    const start = src.indexOf('if (ready && !perf.length)')
    expect(start).toBeGreaterThan(-1)
    const block = src.slice(start, start + 2000)
    expect(block).toContain('{dialogs}')
  })

  it('归因弹窗不再依赖 attr 非空', () => {
    expect(src).not.toMatch(/\{attrOpen && attr &&/)
  })
})
