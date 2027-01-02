import { afterEach, describe, expect, it, vi } from 'vitest'
import { AI_FUNCTIONS, aiFunctionModel, aiFunctionOfTask } from '../functions'
import { OpenAICompatibleClient } from '../client'

describe('AI 分功能清单', () => {
  it('覆盖 UGAEO 全部 AI 功能分组，且每个分组都映射到具体任务类型', () => {
    const ids = AI_FUNCTIONS.map(fn => fn.id)
    expect(ids).toEqual(['topics', 'article', 'imagetext', 'short', 'review', 'chat', 'image', 'embedding'])
    for (const fn of AI_FUNCTIONS) {
      expect(fn.label.length).toBeGreaterThan(0)
      expect(fn.hint.length).toBeGreaterThan(0)
      expect(fn.taskTypes.length).toBeGreaterThan(0)
    }
  })

  it('后台任务类型都能归到正确的功能组', () => {
    expect(aiFunctionOfTask('viralTopics')).toBe('topics')
    expect(aiFunctionOfTask('viralExtract')).toBe('topics')
    expect(aiFunctionOfTask('illustrated')).toBe('article')
    expect(aiFunctionOfTask('articleOutline')).toBe('article')
    expect(aiFunctionOfTask('rewrite')).toBe('article')
    expect(aiFunctionOfTask('imagetext')).toBe('imagetext')
    expect(aiFunctionOfTask('title')).toBe('short')
    expect(aiFunctionOfTask('brief')).toBe('short')
    expect(aiFunctionOfTask('weeklyReview')).toBe('review')
    expect(aiFunctionOfTask('chat')).toBe('chat')
    expect(aiFunctionOfTask('image')).toBe('image')
    expect(aiFunctionOfTask('embedding')).toBe('embedding')
  })

  it('分功能模型只认非空字符串，空白视为跟随档位', () => {
    expect(aiFunctionModel({ topics: 'gpt-6.3-astra' }, 'topics')).toBe('gpt-6.3-astra')
    expect(aiFunctionModel({ topics: '  ' }, 'topics')).toBeUndefined()
    expect(aiFunctionModel({}, 'topics')).toBeUndefined()
    expect(aiFunctionModel(undefined, 'topics')).toBeUndefined()
  })
})

describe('思考模型空正文自动加码重试', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('第一次只返回 reasoning（finish_reason=length）时，自动放大 max_tokens 重试并拿到正文', async () => {
    const budgets: number[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { max_tokens?: number }
        budgets.push(body.max_tokens || 0)
        if (budgets.length === 1) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: '', reasoning_content: '思考中…' }, finish_reason: 'length' }],
              usage: { prompt_tokens: 20, completion_tokens: 40, total_tokens: 60 },
            }),
            { status: 200 }
          )
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '正常' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 20, completion_tokens: 4, total_tokens: 24 },
          }),
          { status: 200 }
        )
      })
    )
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'deepseek-v4-pro' })
    const text = await client.chat([{ role: 'user', content: 'hi' }], { maxTokens: 1400 })
    expect(text).toBe('正常')
    expect(budgets).toHaveLength(2)
    expect(budgets[0]).toBe(1400)
    expect(budgets[1]).toBeGreaterThanOrEqual(4200)
  })

  it('两次都只有思考内容时，提示去「分功能模型」为本功能换模型', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '', reasoning_content: '思考中…' }, finish_reason: 'length' }],
            usage: { prompt_tokens: 20, completion_tokens: 40, total_tokens: 60 },
          }),
          { status: 200 }
        )
      )
    )
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'deepseek-v4-pro' })
    await expect(
      client.chat([{ role: 'user', content: 'hi' }], { maxTokens: 1400 })
    ).rejects.toThrow('设置 → AI 设置 → 分功能模型')
  })
})
