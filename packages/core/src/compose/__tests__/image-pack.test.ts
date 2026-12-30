import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildImagePackZip } from '../image-pack'

const png = 'data:image/png;base64,iVBORw0KGgo='

describe('图文卡片 PNG 包', () => {
  it('按页顺序写 01.png/02.png 与 caption.txt', async () => {
    const bytes = await buildImagePackZip({ title: '三个获客真相', caption: '正文文案', tags: ['获客', '内容'], images: [png, 'data:image/jpeg;base64,/9j/4AAQ'] })
    const zip = await JSZip.loadAsync(bytes)
    expect(Object.keys(zip.files).sort()).toEqual(['01.png', '02.jpg', 'caption.txt', '说明.txt'])
    const caption = await zip.file('caption.txt')!.async('string')
    expect(caption).toContain('三个获客真相')
    expect(caption).toContain('#获客 #内容')
  })

  it('没有可用图片时报错', async () => {
    await expect(buildImagePackZip({ title: 't', caption: 'c', images: ['https://example.com/a.png'] })).rejects.toThrow('卡片图')
  })
})
