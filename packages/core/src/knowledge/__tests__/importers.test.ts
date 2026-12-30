import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { docxXmlToText, extractDocxText, htmlDocumentToText } from '../importers'

describe('docx 文本提取', () => {
  it('保留段落换行与制表符，解码实体', () => {
    const xml = `<?xml version="1.0"?><w:document><w:body>
      <w:p><w:r><w:t>鱼骨 &amp; AEO</w:t></w:r></w:p>
      <w:p><w:r><w:t>第一列</w:t><w:tab/><w:t>第二列</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
      <w:p><w:r><w:t>换行</w:t><w:br/><w:t>第二行</w:t></w:r></w:p>
    </w:body></w:document>`
    const text = docxXmlToText(xml)
    expect(text).toContain('鱼骨 & AEO')
    expect(text).toContain('第一列\t第二列')
    expect(text).toContain('换行\n第二行')
    expect(text).toContain('A\tB')
  })

  it('从 zip 中读取 word/document.xml；损坏文件给中文错误', async () => {
    const zip = new JSZip()
    zip.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>产品手册正文</w:t></w:r></w:p></w:body></w:document>')
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    expect(await extractDocxText(bytes)).toBe('产品手册正文')

    await expect(extractDocxText(new Uint8Array([1, 2, 3]))).rejects.toThrow('不是有效的 .docx')
    const empty = new JSZip()
    empty.file('hello.txt', 'x')
    await expect(extractDocxText(await empty.generateAsync({ type: 'uint8array' }))).rejects.toThrow('缺少正文')
  })

  it('HTML 文件抽取去掉脚本样式并保留段落', () => {
    const text = htmlDocumentToText('<html><head><script>alert(1)</script><style>p{}</style></head><body><h1>标题</h1><p>第一段 &nbsp;内容</p><p>第二段</p></body></html>')
    expect(text).toBe('标题\n第一段  内容\n第二段')
    expect(text).not.toContain('alert')
  })
})
