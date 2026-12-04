import { describe, expect, it } from 'vitest'
import {
  articleToRichHtml,
  imageTextToRichHtml,
  markdownToRichHtml,
} from '../src/lib/content-export'
import { emptyImageTextDraft } from '@ugaeo/core'

describe('Markdown → 公众号可粘贴 HTML', () => {
  it('标题转 h2、段落套行内样式、粗体转 strong', () => {
    const html = markdownToRichHtml('## 小节\n\n这是一段**重点**文字。')
    expect(html).toContain('<h2 style="margin:28px 0 12px;')
    expect(html).toContain('<strong>重点</strong>')
    expect(html).toContain('<p style="margin:0 0 16px;')
  })

  it('图片写成 img 且限制宽度（公众号不会给 class 加样式）', () => {
    const html = markdownToRichHtml('![封面](data:image/png;base64,AAA)')
    expect(html).toContain('<img src="data:image/png;base64,AAA" alt="封面"')
    expect(html).toContain('max-width:100%')
  })

  it('引用与列表成对闭合，不产生裸标签', () => {
    const html = markdownToRichHtml('> 一句引用\n\n- 一\n- 二')
    expect(html).toContain('<blockquote')
    expect(html.match(/<ul/g)?.length).toBe(1)
    expect(html.match(/<\/ul>/g)?.length).toBe(1)
  })

  it('HTML 特殊字符被转义（防注入）', () => {
    const html = markdownToRichHtml('用 <script> 标签试试')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
  })
})

describe('文章 / 图文的整页 HTML', () => {
  it('文章带标题与摘要，正文走 Markdown 渲染', () => {
    const html = articleToRichHtml({
      title: '一篇稿子',
      summary: '一句摘要',
      markdown: '## 第一段\n\n正文',
    })
    expect(html).toContain('<h1')
    expect(html).toContain('一篇稿子')
    expect(html).toContain('一句摘要')
    expect(html).toContain('<h2')
  })

  it('图文按页输出，缺图时说明第几页没生成', () => {
    const draft = {
      ...emptyImageTextDraft(),
      title: '一组图文',
      caption: '先说结论',
      tags: ['效率'],
      pages: [
        { id: 'p1', heading: '结论一', body: '解释一', image: 'data:1' },
        { id: 'p2', heading: '结论二', body: '解释二' },
      ],
    }
    const html = imageTextToRichHtml(draft)
    expect(html).toContain('封面')
    expect(html).toContain('第 2 页')
    expect(html).toContain('（第 2 页图片未生成）')
    expect(html).toContain('#效率')
  })
})
