import { describe, expect, it } from 'vitest'
import { compareVersions, isNewerVersion, normalizeVersion } from '../version'

describe('版本号比较', () => {
  it('按数字段比较，而不是字符串比较', () => {
    expect(compareVersions('2.11.0', '2.9.0')).toBeGreaterThan(0)
    expect(compareVersions('2.9.0', '2.11.0')).toBeLessThan(0)
    expect(compareVersions('2.11.0', '2.11.0')).toBe(0)
  })

  it('段数不齐时缺的按 0 处理', () => {
    expect(compareVersions('2.12', '2.12.0')).toBe(0)
    expect(compareVersions('2.12.0.1', '2.12.0')).toBeGreaterThan(0)
  })

  it('带 v 前缀或其它前缀都能识别', () => {
    expect(normalizeVersion('v2.12.0')).toBe('2.12.0')
    expect(normalizeVersion('release-2.12.0')).toBe('2.12.0')
    expect(normalizeVersion('2.12.0-beta.1')).toBe('2.12.0')
    expect(isNewerVersion('v2.12.0', '2.11.0')).toBe(true)
  })

  it('脏数据不会误判成「有新版本」', () => {
    expect(normalizeVersion('latest')).toBe('0')
    expect(isNewerVersion('latest', '2.11.0')).toBe(false)
  })
})
