/**
 * 正文配图资产（v5.2 编辑 v1）：ugaeo-asset:// 短链解析与引用提取
 */
import { describe, expect, it } from 'vitest'
import { ASSET_SCHEME, assetUrl, extractAssetIds, resolveAssets } from '../assets'
import type { ContentAsset } from '../types'

const asset = (id: string, dataUrl = `data:image/png;base64,${id}`): ContentAsset => ({
  id,
  dataUrl,
  kind: 'inline',
  createdAt: 1,
})

describe('配图资产解析', () => {
  it('assetUrl 生成 ugеao-asset 短链', () => {
    expect(ASSET_SCHEME).toBe('ugaeo-asset://')
    expect(assetUrl('abc')).toBe('ugaeo-asset://abc')
  })

  it('resolveAssets 把正文里的短链替换成 dataURL；未知 id 保留原样', () => {
    const markdown = '开头\n\n![封面](ugaeo-asset://a1)\n\n![缺失](ugaeo-asset://missing)\n\n结尾'
    const resolved = resolveAssets(markdown, [asset('a1')])
    expect(resolved).toContain('![封面](data:image/png;base64,a1)')
    expect(resolved).toContain('![缺失](ugaeo-asset://missing)')
    expect(resolved.startsWith('开头')).toBe(true)
    expect(resolved.endsWith('结尾')).toBe(true)
  })

  it('无资产 / 空正文原样返回，不影响普通 Markdown 与普通外链图片', () => {
    const markdown = '![外链](https://example.com/a.png)\n\n**加粗**'
    expect(resolveAssets(markdown)).toBe(markdown)
    expect(resolveAssets(markdown, [])).toBe(markdown)
    expect(resolveAssets('')).toBe('')
    expect(resolveAssets(markdown, [asset('a1')])).toBe(markdown)
  })

  it('同一资产被多次引用时全部替换', () => {
    const markdown = '![一](ugaeo-asset://a1) 与 ![二](ugaeo-asset://a1)'
    const resolved = resolveAssets(markdown, [asset('a1')])
    expect(resolved.match(/data:image\/png;base64,a1/g)).toHaveLength(2)
  })

  it('extractAssetIds 按出现顺序去重', () => {
    const markdown = '![a](ugaeo-asset://x1)\n![b](ugaeo-asset://x2)\n![c](ugaeo-asset://x1)'
    expect(extractAssetIds(markdown)).toEqual(['x1', 'x2'])
    expect(extractAssetIds('没有配图')).toEqual([])
    expect(extractAssetIds('')).toEqual([])
  })
})
