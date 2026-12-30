import { describe, expect, it } from 'vitest'
import { layoutCardText } from '../card-layout'

describe('图文卡片排版', () => {
  it('按单位宽度换行并限制行数', () => {
    const out = layoutCardText('这是一句很长的结论句用来测试卡片在手机上的自动换行效果以及截断逻辑', 8, 2)
    expect(out.lines.length).toBeLessThanOrEqual(2)
    expect(out.lines.every(l => l.length <= 9)).toBe(true)
  })
  it('空文本返回空行', () => {
    expect(layoutCardText('   ', 10, 2).lines).toEqual([])
  })
  it('短文本不截断', () => {
    const out = layoutCardText('结论先行', 10, 2)
    expect(out.truncated).toBe(false)
    expect(out.lines.join('')).toBe('结论先行')
  })
})
