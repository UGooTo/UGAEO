import { afterEach, describe, expect, it, vi } from 'vitest'
import { OpenAICompatibleClient, extractJSON, normalizeBaseUrl, DEFAULT_AI_BASE_URL } from '../client'

describe('连通性测试 test()', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('思考模型只有 reasoning_content、正文为空时仍判定连通，且给足 max_tokens', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { max_tokens?: number; model?: string }
      expect(body.max_tokens).toBeGreaterThanOrEqual(256)
      expect(body.model).toBe('deepseek-v4.1-flash')
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: { role: 'assistant', content: '', reasoning_content: 'Thinking about 正常...' },
              finish_reason: 'length',
            },
          ],
          usage: { prompt_tokens: 22, completion_tokens: 16, total_tokens: 38 },
        }),
        { status: 200 }
      )
    })
    vi.stubGlobal('fetch', fetchMock)
    const client = new OpenAICompatibleClient({
      apiKey: 'k',
      baseUrl: 'https://example.com/v1',
      model: 'deepseek-v4.1-flash',
    })
    const result = await client.test()
    expect(result.ok).toBe(true)
    expect(result.model).toBe('deepseek-v4.1-flash')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('模型正常回复时 sample 带上回答', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { role: 'assistant', content: '正常' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 22, completion_tokens: 3, total_tokens: 25 },
          }),
          { status: 200 }
        )
      )
    )
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'deepseek-v4-pro' })
    const result = await client.test()
    expect(result.ok).toBe(true)
    expect(result.sample).toBe('正常')
  })

  it('正常生成任务不吞空内容：思考模型只有 reasoning 时报错且提示原因', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: { role: 'assistant', content: '', reasoning_content: 'thinking...' },
                finish_reason: 'length',
              },
            ],
          }),
          { status: 200 }
        )
      )
    )
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'deepseek-v4.1-flash' })
    await expect(client.chat([{ role: 'user', content: 'hi' }])).rejects.toThrow('模型只输出了思考内容')
  })
})

describe('normalizeBaseUrl', () => {
  it('默认使用中转站地址', () => {
    expect(normalizeBaseUrl()).toBe(DEFAULT_AI_BASE_URL)
    expect(normalizeBaseUrl('')).toBe(DEFAULT_AI_BASE_URL)
  })

  it('保留已有的 /v1 并去掉尾部斜杠', () => {
    expect(normalizeBaseUrl('https://api.ugooto-ai.com/v1/')).toBe('https://api.ugooto-ai.com/v1')
  })

  it('缺少版本段时自动补 /v1', () => {
    expect(normalizeBaseUrl('https://api.ugooto-ai.com')).toBe('https://api.ugooto-ai.com/v1')
    expect(normalizeBaseUrl('https://api.ugooto-ai.com/api')).toBe('https://api.ugooto-ai.com/api/v1')
  })

  it('用户粘贴完整 completions 地址时回退到根路径', () => {
    expect(normalizeBaseUrl('https://api.ugooto-ai.com/v1/chat/completions')).toBe(
      'https://api.ugooto-ai.com/v1'
    )
  })

  it('支持其他版本号', () => {
    expect(normalizeBaseUrl('https://x.com/v2')).toBe('https://x.com/v2')
  })
})

describe('extractJSON', () => {
  it('解析纯 JSON', () => {
    expect(extractJSON<{ titles: string[] }>('{"titles":["a"]}')).toEqual({ titles: ['a'] })
  })

  it('解析代码块包裹的 JSON', () => {
    expect(extractJSON<{ tags: string[] }>('```json\n{"tags":["x","y"]}\n```')).toEqual({
      tags: ['x', 'y'],
    })
  })

  it('解析前后带解释文字的 JSON', () => {
    expect(extractJSON<{ summary: string }>('结果如下：\n{"summary":"ok"}\n以上')).toEqual({
      summary: 'ok',
    })
  })

  it('无法解析时返回 null', () => {
    expect(extractJSON('完全不是 JSON')).toBeNull()
  })
})

describe('DeepSeek v4 思考开关与长文预算', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('deepseek-v4 系默认带 thinking: disabled，并在正文返回后正常结束', async () => {
    const bodies: Array<Record<string, unknown>> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>)
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 },
          }),
          { status: 200 }
        )
      })
    )
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'deepseek-v4-pro' })
    const text = await client.chat([{ role: 'user', content: '写文章' }], { maxTokens: 8192 })
    expect(text).toBe('{"ok":true}')
    expect(bodies[0].thinking).toEqual({ type: 'disabled' })
    expect(bodies[0].max_tokens).toBe(8192)
  })

  it('非 DeepSeek 模型不发送 thinking 字段', async () => {
    const bodies: Array<Record<string, unknown>> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>)
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }),
          { status: 200 }
        )
      })
    )
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'gpt-6.3-astra' })
    await client.chat([{ role: 'user', content: 'hi' }], { maxTokens: 512 })
    expect(bodies[0].thinking).toBeUndefined()
  })

  it('网关不认 thinking 字段返回 400 时自动去掉并重试', async () => {
    const bodies: Array<Record<string, unknown>> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        bodies.push(body)
        if (body.thinking) {
          return new Response(JSON.stringify({ error: { message: 'unknown field: thinking' } }), { status: 400 })
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }),
          { status: 200 }
        )
      })
    )
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'deepseek-v4-pro' })
    await expect(client.chat([{ role: 'user', content: 'hi' }], { maxTokens: 1000 })).resolves.toBe('ok')
    expect(bodies).toHaveLength(2)
    expect(bodies[0].thinking).toEqual({ type: 'disabled' })
    expect(bodies[1].thinking).toBeUndefined()
  })

  it('8192 预算被思考吃光时，自动加到 16384 重试（不再封顶在 8192）', async () => {
    const budgets: number[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { max_tokens?: number }
        budgets.push(body.max_tokens || 0)
        if (budgets.length === 1) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: '', reasoning_content: 'thinking long...' }, finish_reason: 'stop' }],
              usage: { prompt_tokens: 100, completion_tokens: 8192, total_tokens: 8292 },
            }),
            { status: 200 }
          )
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '{"title":"ok"}' }, finish_reason: 'stop' }] }),
          { status: 200 }
        )
      })
    )
    const client = new OpenAICompatibleClient({ apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'deepseek-v4-pro' })
    const text = await client.chat([{ role: 'user', content: '写长文' }], { maxTokens: 8192 })
    expect(text).toBe('{"title":"ok"}')
    expect(budgets).toEqual([8192, 16384])
  })
})
