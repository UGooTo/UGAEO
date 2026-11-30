/**
 * API 地址锁 + 微 3D 开关
 *
 * 重点验证：
 * 1. 验证码只认 5584（含首尾空格），空值与错误值一律不通过；
 * 2. 地址框默认是只读的，右侧有可见的锁按钮，不能直接改；
 * 3. 开关是 role=switch 且带 aria-checked，用渐变轨道而不是纯色块。
 */
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { API_UNLOCK_CODE, verifyUnlockCode } from '../src/lib/api-unlock'
import { ApiBaseUrlField } from '../src/components/api-base-url-field'
import { Switch3D } from '../src/components/switch-3d'

describe('API 地址解锁验证码', () => {
  it('正确验证码通过', () => {
    expect(API_UNLOCK_CODE).toBe('5584')
    expect(verifyUnlockCode('5584')).toBe(true)
  })

  it('首尾空格不影响判定', () => {
    expect(verifyUnlockCode('  5584 ')).toBe(true)
  })

  it('留空、错误、非字符串一律不通过', () => {
    expect(verifyUnlockCode('')).toBe(false)
    expect(verifyUnlockCode('   ')).toBe(false)
    expect(verifyUnlockCode('1234')).toBe(false)
    expect(verifyUnlockCode(null)).toBe(false)
    expect(verifyUnlockCode(undefined)).toBe(false)
  })
})

describe('API 地址输入框', () => {
  const html = renderToStaticMarkup(
    createElement(ApiBaseUrlField, { value: '', onChange: vi.fn() }),
  )

  it('默认锁定：只读 + 显示锁按钮', () => {
    expect(html).toContain('readonly')
    expect(html).toContain('aria-label="解锁 API 地址"')
    expect(html).toContain('默认锁定为官方中转站')
  })

  it('占位符指向官方中转站', () => {
    expect(html).toContain('api.ugooto-ai.com/v1')
  })

  it('未点锁时不渲染验证码弹窗', () => {
    expect(html).not.toContain('需要验证 API 的合规性')
  })
})

describe('微 3D 开关', () => {
  const on = renderToStaticMarkup(
    createElement(Switch3D, { checked: true, onChange: vi.fn(), label: '启用 AI 能力' }),
  )
  const off = renderToStaticMarkup(
    createElement(Switch3D, { checked: false, onChange: vi.fn(), label: '启用 AI 能力' }),
  )

  it('语义正确：role=switch 带 aria-checked', () => {
    expect(on).toContain('role="switch"')
    expect(on).toContain('aria-checked="true"')
    expect(off).toContain('aria-checked="false"')
  })

  it('有立体感：渐变轨道 + 内阴影旋钮', () => {
    expect(on).toContain('bg-gradient-to-b')
    expect(on).toContain('from-emerald-400')
    expect(on).toContain('inset_0_2px_6px')
    expect(off).toContain('from-slate-200')
  })

  it('开与关的旋钮位置不同', () => {
    expect(on).toContain('translate-x-[23px]')
    expect(off).toContain('translate-x-[3px]')
  })
})
