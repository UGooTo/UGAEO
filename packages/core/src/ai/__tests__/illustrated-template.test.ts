/**
 * 文章生成接入模板 / 热点 / 平台 / 篇幅 / 标题候选（v5.2）
 *
 * 锁三件事：
 * - 不传新字段时提示词与旧版一致（「950~1300 字」「4 个小节」「没有模板区块」）；
 * - 传了模板 / 热点 / 平台 / 篇幅后，提示词里能逐项找到对应约束；
 * - 标题候选解析要去重、过滤主标题、跳过超长与非法项。
 */
import { describe, expect, it } from 'vitest'
import { articlePipelinePrompt, parseArticlePipeline } from '../illustrated'

const base = { topic: '怎么用 AI 写选题' }

describe('articlePipelinePrompt · 旧行为不变', () => {
  it('不传新字段时保持旧字数区间、4 个小节且没有模板 / 热点 / 标题候选区块', () => {
    const prompt = articlePipelinePrompt(base)
    expect(prompt).toContain('950~1300 个汉字')
    expect(prompt).toContain('【结构】4 个小节')
    expect(prompt).toContain('共 5 张')
    expect(prompt).not.toContain('【写作模板】')
    expect(prompt).not.toContain('【热点背景】')
    expect(prompt).not.toContain('【目标平台】')
    expect(prompt).not.toContain('【标题候选】')
    expect(prompt).not.toContain('"titles"')
  })
})

describe('articlePipelinePrompt · 篇幅', () => {
  it('短 / 中 / 长对应不同字数区间与小节数', () => {
    const short = articlePipelinePrompt({ ...base, length: 'short' })
    expect(short).toContain('800~1200 个汉字')
    expect(short).toContain('【结构】3 个小节')

    const medium = articlePipelinePrompt({ ...base, length: 'medium' })
    expect(medium).toContain('1500~2200 个汉字')
    expect(medium).toContain('【结构】4 个小节')

    const long = articlePipelinePrompt({ ...base, length: 'long' })
    expect(long).toContain('2500~3500 个汉字')
    expect(long).toContain('【结构】5 个小节')
  })

  it('显式 sections 优先于篇幅默认小节数', () => {
    const prompt = articlePipelinePrompt({ ...base, length: 'long', sections: 3 })
    expect(prompt).toContain('【结构】3 个小节')
  })
})

describe('articlePipelinePrompt · 模板 / 热点 / 平台 / 标题候选', () => {
  it('结构模板把公式、示例与结构要求写进提示词', () => {
    const prompt = articlePipelinePrompt({
      ...base,
      template: {
        name: '清单体',
        kind: 'structure',
        formula: '开头点出 {读者痛点} → 3–5 个要点 → 结尾 {行动引导}',
        example: '总-分-总：先给结论，再逐条展开',
      },
    })
    expect(prompt).toContain('【写作模板】')
    expect(prompt).toContain('- 类型：结构骨架')
    expect(prompt).toContain('- 名称：清单体')
    expect(prompt).toContain('开头点出 {读者痛点}')
    expect(prompt).toContain('- 示例：总-分-总')
    expect(prompt).toContain('正文结构按这个公式组织小节')
  })

  it('标题公式与开头钩子给出各自的写作要求', () => {
    const title = articlePipelinePrompt({
      ...base,
      template: { name: '反常识', kind: 'title', formula: '为什么 {常识做法} 反而让 {结果} 更差' },
    })
    expect(title).toContain('- 类型：标题公式')
    expect(title).toContain('主标题与标题候选要贴合这个标题公式')

    const hook = articlePipelinePrompt({
      ...base,
      template: { name: '痛点场景开场', kind: 'hook', formula: '先写一个具体场景' },
    })
    expect(hook).toContain('- 类型：开头钩子')
    expect(hook).toContain('开头前 150 字按这个钩子写法展开')
  })

  it('热点上下文带平台名、排名与「禁止硬蹭」约束', () => {
    const prompt = articlePipelinePrompt({
      ...base,
      hotContext: { platform: 'zhihu', rank: 3, title: 'AI 写作工具怎么选', fetchedAt: 1 },
    })
    expect(prompt).toContain('【热点背景】知乎 热榜第 3 位：「AI 写作工具怎么选」')
    expect(prompt).toContain('禁止硬蹭')
  })

  it('目标平台给出调性说明与标题长度区间；未知平台只写名字', () => {
    const zhihu = articlePipelinePrompt({ ...base, platform: 'zhihu' })
    expect(zhihu).toContain('【目标平台】知乎：')
    expect(zhihu).toContain('标题长度 16–32 字')

    const unknown = articlePipelinePrompt({ ...base, platform: 'somewhere' })
    expect(unknown).toContain('【目标平台】somewhere')
  })

  it('titles 开启时提示词要求 3 个候选标题并写入输出 JSON', () => {
    const prompt = articlePipelinePrompt({ ...base, titles: true })
    expect(prompt).toContain('【标题候选】额外给 3 个不同角度的候选标题')
    expect(prompt).toContain('"titles":["候选标题1","候选标题2","候选标题3"]')
  })
})

describe('articlePipelinePrompt · 按大纲重写（v5.2 编辑 v1）', () => {
  it('传 outline 时把章节与要点按序写进提示词', () => {
    const prompt = articlePipelinePrompt({
      ...base,
      outline: ['为什么复盘没用：结论没人看；数据没回填', '三个动作：建表；每周复盘', '结尾行动引导：评论区聊聊'],
    })
    expect(prompt).toContain('【大纲】请严格按以下章节顺序与要点展开')
    expect(prompt).toContain('1. 为什么复盘没用：结论没人看；数据没回填')
    expect(prompt).toContain('3. 结尾行动引导：评论区聊聊')
  })

  it('不传 outline 时不出现大纲区块', () => {
    expect(articlePipelinePrompt(base)).not.toContain('【大纲】')
  })
})

describe('parseArticlePipeline · 标题候选', () => {
  const raw = JSON.stringify({
    title: '主标题',
    titles: ['「候选一」', '候选二', '主标题', '候选一', '', '   ', 'x'.repeat(41), '候选三'],
    summary: '摘要',
    tags: ['选题', '#AI'],
    markdown: '## 小节\n\n正文',
    images: [{ anchor: '', prompt: '封面' }],
  })

  it('解析候选标题：去引号、去重、过滤主标题 / 空串 / 超长项，最多 5 个', () => {
    const result = parseArticlePipeline(raw)
    expect(result).not.toBeNull()
    expect(result!.title).toBe('主标题')
    expect(result!.titles).toEqual(['候选一', '候选二', '候选三'])
    expect(result!.tags).toEqual(['选题', 'AI'])
  })

  it('模型没给 titles 时结果里不出现 titles 字段（保持旧返回形状）', () => {
    const result = parseArticlePipeline(
      JSON.stringify({ title: '只有主标题', summary: '', tags: [], markdown: '## 一\n\n正文', images: [] })
    )
    expect(result).not.toBeNull()
    expect(result!.titles).toBeUndefined()
    expect('titles' in result!).toBe(false)
  })

  it('缺标题或正文时返回 null，不产半成品', () => {
    expect(parseArticlePipeline(JSON.stringify({ title: '', markdown: '正文' }))).toBeNull()
    expect(parseArticlePipeline(JSON.stringify({ title: '标题', markdown: '' }))).toBeNull()
    expect(parseArticlePipeline('不是 JSON')).toBeNull()
  })
})
