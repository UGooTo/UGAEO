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
