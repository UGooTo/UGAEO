import { describe, expect, it } from 'vitest'
import {
  applyImages,
  checkArticle,
  checkScore,
  countChinese,
  duplicatedAlts,
  longestParagraph,
  parseArticlePipeline,
  sectionCount,
} from '../../ai/illustrated'
import {
  checkImageText,
  emptyImageTextDraft,
  fallbackImagePrompt,
  imageTextScore,
  parseImageText,
  topIssue,
  type ImageTextDraft,
} from '../../compose/imagetext'

const MD = `## 一、先看清问题

很多人以为工具越多越好，其实不是。

## 二、怎么选

先想清楚自己每天要发几条。

## 三、落地

从一个平台开始试。`

describe('文章流水线解析', () => {
  it('正常 JSON 能解析出标题、正文、配图建议', () => {
    const raw = JSON.stringify({
      title: '别急着买工具',
      summary: '一句摘要',
      tags: ['#工具', '效率'],
      markdown: MD,
      images: [{ anchor: '', prompt: '封面画面' }, { anchor: '二、怎么选', prompt: '第二节画面' }],
      note: '适合刚起步的人',
    })
    const parsed = parseArticlePipeline(raw)!
    expect(parsed.title).toBe('别急着买工具')
    expect(parsed.tags).toEqual(['工具', '效率'])
    expect(parsed.images).toHaveLength(2)
    expect(parsed.images[0].anchor).toBe('')
  })

  it('带代码块包裹也能解析，缺正文或标题则返回 null', () => {
    const wrapped = '```json\n' + JSON.stringify({ title: 'T', markdown: MD }) + '\n```'
    expect(parseArticlePipeline(wrapped)?.title).toBe('T')
    expect(parseArticlePipeline(JSON.stringify({ title: 'T', markdown: '' }))).toBeNull()
    expect(parseArticlePipeline('不是 JSON')).toBeNull()
  })
})

describe('图片插入', () => {
  it('封面插到最前，其余插到对应小节标题之后', () => {
    const out = applyImages(
      MD,
      [
        { anchor: '', prompt: '封面' },
        { anchor: '二、怎么选', prompt: '第二节' },
      ],
      ['data:cover', 'data:section2'],
    )
    expect(out.startsWith('![封面图](data:cover)')).toBe(true)
    const lines = out.split('\n')
    const headingIndex = lines.findIndex(l => l.trim() === '## 二、怎么选')
    expect(lines[headingIndex + 2]).toContain('![二、怎么选](data:section2)')
  })

  it('锚点对不上就追加到末尾，绝不丢图', () => {
    const out = applyImages(MD, [{ anchor: '不存在的小节', prompt: 'x' }], ['data:x'])
    expect(out).toContain('![不存在的小节](data:x)')
    expect(out.trimEnd().endsWith('(data:x)')).toBe(true)
  })

  it('没生成成功的图（null）直接跳过', () => {
    const out = applyImages(MD, [{ anchor: '二、怎么选', prompt: 'x' }], [null])
    expect(out).not.toContain('![二、怎么选]')
    expect(out.replace(/\s/g, '')).toBe(MD.replace(/\s/g, ''))
  })
})

describe('文章质检', () => {
  it('数汉字、最长段、小节数', () => {
    expect(countChinese('## 标题\n\n你好，世界！123')).toBe(6)
    expect(sectionCount(MD)).toBe(3)
    expect(longestParagraph(MD)).toBeGreaterThan(10)
  })

  it('短标题 + 无配图会给出不通过的检查项', () => {
    const checks = checkArticle(MD, '太短的标题')
    const byId = Object.fromEntries(checks.map(c => [c.id, c]))
    expect(byId.title.ok).toBe(true) // 5 字标题本身是通过的
    expect(byId.images.ok).toBe(false)
    expect(checkScore(checks)).toBeLessThan(100)
  })

  it('超长段落与 AI 套话会被点名', () => {
    const bad = `## 一\n\n${'这是一段很长的文字。'.repeat(20)}\n\n本文将告诉你答案。`
    const checks = checkArticle(bad, '一个足够好的标题不超过二十六字')
    expect(checks.find(c => c.id === 'paragraph')!.ok).toBe(false)
    expect(checks.find(c => c.id === 'smell')!.ok).toBe(false)
  })

  it('重复的图片 alt 会被识别', () => {
    expect(duplicatedAlts('![同图](a)\n![同图](b)')).toEqual(['同图'])
  })
})

describe('图文解析与体检', () => {
  const raw = JSON.stringify({
    title: '三步搞定封面',
    caption: '先说结论：封面比排版重要。你会怎么选？',
    tags: ['封面', '排版', '小红书'],
    coverPrompt: '封面画面',
    pages: [
      { heading: '封面决定点击', body: '前 3 秒决定去留', imagePrompt: '画面一' },
      { heading: '一页一句', body: '别把正文搬上去' },
    ],
  })

  it('解析出封面提示词与每页内容，缺 imagePrompt 自动补', () => {
    const parsed = parseImageText(raw, '清爽白底')!
    expect(parsed.title).toBe('三步搞定封面')
    expect(parsed.pages).toHaveLength(2)
    expect(parsed.pages[0].imagePrompt).toBe('画面一')
    expect(parsed.pages[1].imagePrompt).toContain('清爽白底')
  })

  it('兜底画面描述包含主题与风格', () => {
    expect(fallbackImagePrompt('结论', '解释', '深色杂志')).toContain('深色杂志')
  })

  it('空稿会全部不合格，填好之后分数提升', () => {
    const empty = emptyImageTextDraft()
    const emptyChecks = checkImageText(empty)
    expect(imageTextScore(emptyChecks)).toBeLessThan(60)
    expect(topIssue(emptyChecks)?.id).toBe('title')

    const good: ImageTextDraft = {
      title: '三步搞定封面',
      caption: '先说结论：封面比排版重要。' + '再多写一些让人看得懂的解释文字。'.repeat(4) + '你会怎么选？',
      tags: ['封面', '排版', '小红书', '设计'],
      pages: [
        { id: 'p1', heading: '封面决定点击', body: '前 3 秒决定去留', image: 'data:1' },
        { id: 'p2', heading: '一页一句', body: '别把正文搬上去', image: 'data:2' },
      ],
      style: '清爽白底',
      updatedAt: Date.now(),
    }
    expect(imageTextScore(checkImageText(good))).toBeGreaterThanOrEqual(90)
  })

  it('每页字数超限会被点名到具体页码', () => {
    const draft: ImageTextDraft = {
      ...emptyImageTextDraft(),
      title: '标题',
      pages: [{ id: 'p2', heading: '这一页的标题实在是太长了根本放不下', body: '短' }],
    }
    const heading = checkImageText(draft).find(c => c.id === 'heading')!
    expect(heading.ok).toBe(false)
    expect(heading.detail).toContain('2')
  })
})
