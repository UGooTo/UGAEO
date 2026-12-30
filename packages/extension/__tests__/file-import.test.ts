import { describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { extractFileText, titleFromFilename } from '../src/lib/knowledge/file-import'

vi.mock('../src/lib/knowledge/pdf', () => ({
  extractPdfText: vi.fn(async (bytes: Uint8Array) => (bytes.length ? 'PDF 里的正文内容' : '')),
}))

function makeFile(name: string, content: string | Uint8Array, type = '') {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  return {
    name,
    size: bytes.length,
    type,
    text: async () => new TextDecoder().decode(bytes),
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  }
}

describe('知识库文件导入', () => {
  it('标题取文件名去扩展名', () => {
    expect(titleFromFilename('产品手册.v2.docx')).toBe('产品手册.v2')
    expect(titleFromFilename('')).toBe('未命名资料')
  })

  it('md/txt 直接读文本，html 去标签', async () => {
    const md = await extractFileText(makeFile('介绍.md', '# 鱼骨 AEO\n\n正文'))
    expect(md).toEqual({ title: '介绍', text: '# 鱼骨 AEO\n\n正文', sourceType: 'file' })
    const html = await extractFileText(makeFile('page.html', '<html><body><script>x</script><h1>标题</h1><p>段落</p></body></html>'))
    expect(html.text).toBe('标题\n段落')
  })

  it('docx 从 zip 里抽正文；pdf 走 pdf 模块；旧版 doc 与未知格式报错', async () => {
    const zip = new JSZip()
    zip.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Word 正文</w:t></w:r></w:p></w:body></w:document>')
    const docx = await extractFileText(makeFile('方案.docx', await zip.generateAsync({ type: 'uint8array' })))
    expect(docx).toMatchObject({ title: '方案', text: 'Word 正文' })

    const pdf = await extractFileText(makeFile('报告.pdf', new Uint8Array([1, 2, 3])))
    expect(pdf).toMatchObject({ title: '报告', text: 'PDF 里的正文内容' })

    await expect(extractFileText(makeFile('旧文档.doc', 'x'))).rejects.toThrow('.docx')
    await expect(extractFileText(makeFile('图片.png', 'x'))).rejects.toThrow('暂不支持')
  })

  it('超过 10MB 与空内容被拒绝', async () => {
    const big = makeFile('big.txt', 'x')
    big.size = 11 * 1024 * 1024
    await expect(extractFileText(big)).rejects.toThrow('10MB')
    await expect(extractFileText(makeFile('empty.txt', '   '))).rejects.toThrow('没有可提取的文字')
  })
})
