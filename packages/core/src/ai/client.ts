/**
 * OpenAI 兼容客户端
 *
 * 支持任意 OpenAI 协议兼容的中转站 / 自建网关：
 *   - POST {baseUrl}/chat/completions
 *   - GET  {baseUrl}/models
 *
 * 默认对接 Ugooto AI 中转站。
 */
import { AI_BASE_URL } from '../endpoints'
import { extractEndpointTypes } from './model-catalog'

/** 默认中转站地址（OpenAI 兼容，含 /v1）；域名统一由 endpoints.ts 提供 */
export const DEFAULT_AI_BASE_URL = AI_BASE_URL

/** 默认模型（均衡档位的 AI 逻辑 / 文本模型） */
export const DEFAULT_AI_MODEL = 'deepseek-v4-pro'

export interface AIConfig {
  provider?: 'openai' | 'claude' | 'local' | 'none'
  apiKey?: string
  /** 形如 https://api.ugooto-ai.com/v1 */
  baseUrl?: string
  model?: string
  /** 0 ~ 2，默认 0.7 */
  temperature?: number
  /** 单次请求超时（毫秒），默认 90s */
  timeout?: number
  /** v4 M6：每次调用后用到的 token / 张数回调（供本地算力账本记账） */
  onUsage?: (usage: AICallUsage) => void
}

/** 一次模型调用的用量（chat / embedding / image） */
export interface AICallUsage {
  kind: 'chat' | 'image' | 'embedding'
  model: string
  promptTokens: number
  completionTokens: number
  totalTokens: number
  /** 响应未返回 usage 时为 true（token 按估算或 0 记） */
  estimated: boolean
  images?: number
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatOptions {
  model?: string
  temperature?: number
  maxTokens?: number
  timeout?: number
  signal?: AbortSignal
  /**
   * 允许「返回了 choice 但正文为空」（典型是思考模型把 token 全用在 reasoning 上）。
   * 仅连通性测试使用；正常生成任务必须拿到正文，仍会按空内容报错。
   */
  allowEmptyContent?: boolean
  /**
   * 是否向模型发送 `thinking: { type: 'disabled' }`（默认对 DeepSeek v4 / R1 系自动开启）。
   * 长文任务（爆款文章）在思考模型上会把 8192 的输出预算全花在 reasoning 上、正文为空；
   * 关闭思考后稳定 30~40s 出稿，也省 token。个别网关不支持该字段时会自动去掉重试。
   */
  thinking?: 'disabled' | 'enabled'
}

export interface ModelInfo {
  id: string
  ownedBy?: string
  /** 网关声明的能力（NewAPI 系 `supported_endpoint_types`），用于区分文本 / 生图模型 */
  endpoints?: string[]
}

export interface GenerateImageOptions {
  /** 生图模型名；不传用客户端默认模型 */
  model?: string
  /** 形如 1024x1024，不传则由服务端取默认尺寸 */
  size?: string
  /** 出图张数，默认 1 */
  n?: number
  timeout?: number
  signal?: AbortSignal
}

export interface GeneratedImage {
  /** 接口直接返回 base64 时给出的 dataURL */
  dataUrl?: string
  /** 接口只给图片地址时给出的 URL，由调用方决定要不要下载 */
  url?: string
  /** 部分模型会返回改写后的提示词 */
  revisedPrompt?: string
  model: string
  /** v4 M6：出图张数（记账用） */
  usage?: { images: number }
}

/** AI 请求错误，带可读的中文提示 */
export class AIError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'AIError'
    this.status = status
  }
}

/**
 * 规范化 Base URL
 * - 去掉尾部斜杠
 * - 若用户填了完整 chat/completions 地址，则回退到 /v1 根路径
 * - 若既没有 /v1 也没有版本段，自动补 /v1
 */
export function normalizeBaseUrl(input?: string): string {
  const raw = (input || DEFAULT_AI_BASE_URL).trim()
  if (!raw) return DEFAULT_AI_BASE_URL

  let url = raw.replace(/\/+$/, '')
  url = url.replace(/\/chat\/completions$/i, '')

  // 已经带版本段（/v1、/v2、/openai/v1 等）则不再追加
  if (/\/v\d+[a-z0-9-]*$/i.test(url)) return url
  // 兼容 .../compatible-mode 这类不带版本的中转路径
  if (/\/api$/i.test(url)) return `${url}/v1`

  return `${url}/v1`
}

function buildUrl(baseUrl: string | undefined, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}${path}`
}

/**
 * 把 HTTP 错误翻译成可读中文
 */
function describeHttpError(status: number, body: string): string {
  const detail = body.slice(0, 300)
  switch (status) {
    case 400:
      return `请求参数有误（400）：${detail}`
    case 401:
      return 'API Key 无效或已过期（401），请检查中转站密钥'
    case 402:
      return '账户额度不足（402），请前往中转站充值'
    case 403:
      return '无权访问该模型（403），请确认密钥权限与模型名'
    case 404:
      return `接口地址或模型不存在（404），请检查 Base URL 与模型名：${detail}`
    case 429:
      return '请求过于频繁或并发超限（429），请稍后重试'
    case 500:
    case 502:
    case 503:
    case 504:
      return `中转站服务异常（${status}），请稍后重试：${detail}`
    default:
      return `请求失败（${status}）：${detail}`
  }
}

async function readErrorBody(response: Response): Promise<string> {
  try {
    const text = await response.text()
    try {
      const json = JSON.parse(text) as { error?: { message?: string } | string; message?: string }
      const err = json.error
      if (typeof err === 'string') return err
      if (err?.message) return err.message
      if (json.message) return json.message
    } catch {
      // 非 JSON，直接返回文本
    }
    return text
  } catch {
    return ''
  }
}

/**
 * OpenAI 兼容客户端
 */
export class OpenAICompatibleClient {
  private onUsage?: (usage: AICallUsage) => void
  private readonly baseUrl: string
  private readonly apiKey: string
  private readonly defaultModel: string
  private readonly temperature: number
  private readonly timeout: number

  constructor(config: AIConfig) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl)
    this.apiKey = (config.apiKey || '').trim()
    this.defaultModel = config.model || DEFAULT_AI_MODEL
    this.temperature = config.temperature ?? 0.7
    this.timeout = config.timeout ?? 90_000
    this.onUsage = config.onUsage
  }

  private notifyUsage(usage: AICallUsage): void {
    try {
      this.onUsage?.(usage)
    } catch {
      // 记账失败不影响主流程
    }
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    }
    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`
    }
    return headers
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeout: number,
    outerSignal?: AbortSignal
  ): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    const onAbort = () => controller.abort()
    outerSignal?.addEventListener('abort', onAbort)

    try {
      return await fetch(url, { ...init, signal: controller.signal })
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        throw new AIError(`AI 请求超时（${Math.round(timeout / 1000)}秒）`)
      }
      throw new AIError(`网络请求失败：${(error as Error).message}`)
    } finally {
      clearTimeout(timer)
      outerSignal?.removeEventListener('abort', onAbort)
    }
  }

  /**
   * 拉取可用模型列表
   */
  async listModels(): Promise<ModelInfo[]> {
    const response = await this.fetchWithTimeout(
      buildUrl(this.baseUrl, '/models'),
      { method: 'GET', headers: this.headers() },
      30_000
    )

    if (!response.ok) {
      throw new AIError(describeHttpError(response.status, await readErrorBody(response)), response.status)
    }

    const payload = (await response.json()) as
      | { data?: Array<Record<string, unknown>> }
      | Array<Record<string, unknown>>
    // 少数网关直接返回数组，别因为少一层 data 就报「拉不到模型」
    const rows = Array.isArray(payload) ? payload : payload.data || []

    const models = rows
      .filter(m => typeof m?.id === 'string' && m.id)
      .map(m => {
        const endpoints = extractEndpointTypes(m)
        return {
          id: m.id as string,
          ownedBy: typeof m.owned_by === 'string' ? m.owned_by : undefined,
          ...(endpoints.length ? { endpoints } : {}),
        }
      })

    return models.sort((a, b) => a.id.localeCompare(b.id))
  }

  /**
   * 对话补全（非流式）并返回用量（M6）
   *
   * usage 解析 OpenAI 兼容字段 prompt_tokens / completion_tokens / total_tokens；
   * 网关没返回 usage 时字段记 0 并标 estimated=true，同时通知 onUsage 记账。
   *
   * 对 DeepSeek v4 等「先思考再回答」的模型默认关闭思考（thinking: disabled）：
   * 爆款文章这类长 JSON 任务在思考模式下会用满 8192 输出预算、正文为空（v2.20 修复）。
   */
  async chatWithUsage(
    messages: ChatMessage[],
    options: ChatOptions = {}
  ): Promise<{ text: string; usage: AICallUsage }> {
    const model = options.model || this.defaultModel
    const baseTimeout = options.timeout ?? this.timeout
    const disableThinking =
      options.thinking !== 'enabled' && /^deepseek[-_.]?(v4|r1)/i.test(model)

    const request = async (
      maxTokens: number | undefined,
      withThinkingDisabled: boolean,
      timeoutMs: number
    ) => {
      const body = {
        model,
        messages,
        temperature: options.temperature ?? this.temperature,
        ...(maxTokens ? { max_tokens: maxTokens } : {}),
        // DeepSeek v4 系支持 thinking: { type: 'disabled' }；不支持该字段的网关会在下面自动去掉重试
        ...(withThinkingDisabled ? { thinking: { type: 'disabled' } } : {}),
        stream: false,
      }
      const response = await this.fetchWithTimeout(
        buildUrl(this.baseUrl, '/chat/completions'),
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify(body),
        },
        timeoutMs,
        options.signal
      )

      if (!response.ok) {
        const errorText = await readErrorBody(response)
        // 少数中转站不认识 thinking 字段会直接 400：去掉后原样重试一次
        if (
          withThinkingDisabled &&
          response.status === 400 &&
          /thinking|unknown|unsupported|extra/i.test(errorText)
        ) {
          return request(maxTokens, false, timeoutMs)
        }
        throw new AIError(describeHttpError(response.status, errorText), response.status)
      }

      const data = (await response.json()) as {
        choices?: Array<{
          message?: {
            content?: string | null
            reasoning_content?: string | null
            reasoning_items?: unknown
          }
          text?: string
          finish_reason?: string
        }>
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
        error?: { message?: string }
      }

      if (data.error?.message) {
        throw new AIError(data.error.message)
      }

      const choice = data.choices?.[0]
      const content = choice?.message?.content ?? choice?.text ?? ''
      // 思考类模型（deepseek-v4.1-flash / gpt-6.x 等）可能只输出 reasoning_content，
      // 正文为空且 finish_reason=length：说明 token 配额被思考用完了
      const reasoningItems = choice?.message?.reasoning_items
      const hasReasoning = Boolean(
        choice?.message?.reasoning_content || (Array.isArray(reasoningItems) && reasoningItems.length > 0)
      )

      const promptTokens = Math.max(0, Math.round(data.usage?.prompt_tokens || 0))
      const completionTokens = Math.max(0, Math.round(data.usage?.completion_tokens || 0))
      const totalTokens = Math.max(0, Math.round(data.usage?.total_tokens || promptTokens + completionTokens))
      const usage: AICallUsage = {
        kind: 'chat',
        model,
        promptTokens,
        completionTokens,
        totalTokens,
        estimated: !data.usage,
      }
      this.notifyUsage(usage)
      return { content, hasReasoning, finishReason: choice?.finish_reason, usage }
    }

    const maxTokens = options.maxTokens
    let result = await request(maxTokens, disableThinking, baseTimeout)

    // 预算被思考吃光时，自动把 max_tokens 加到 3 倍（至少 2048，封顶 16384）并给足超时重试一次：
    // 标题 / 摘要 / 选题推荐 / 长文这些任务在思考模型上都可能只吐思考不吐正文。
    if (
      !result.content.trim() &&
      !options.allowEmptyContent &&
      maxTokens &&
      (result.hasReasoning || result.finishReason === 'length')
    ) {
      const boosted = Math.min(16384, Math.max(maxTokens * 3, 2048))
      if (boosted > maxTokens) {
        // 重试时保持关闭思考；若网关实际仍要求思考，长文可能要 2 分钟以上，给 240s 超时
        result = await request(boosted, disableThinking, Math.max(baseTimeout, 240_000))
      }
    }

    if (!result.content.trim() && !options.allowEmptyContent) {
      if (result.hasReasoning || result.finishReason === 'length') {
        throw new AIError(
          '模型只输出了思考内容，没有正文（已自动加大输出上限仍不足），请到「设置 → AI 设置 → 分功能模型」为本功能换一个非思考模型'
        )
      }
      throw new AIError('模型返回了空内容，请更换模型或稍后重试')
    }

    return { text: result.content, usage: result.usage }
  }

  /** 对话补全（仅返回文本，保持旧调用方零改动） */
  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    const { text } = await this.chatWithUsage(messages, options)
    return text
  }

  /**
   * 文本向量（OpenAI 兼容 POST /embeddings）
   *
   * 用于知识库混合检索；网关不支持时由调用方降级回 BM25，不抛给用户。
   */
  async embed(input: string[], options: { model?: string; timeout?: number } = {}): Promise<number[][]> {
    const texts = input.map(t => (t || '').trim()).filter(Boolean)
    if (!texts.length) return []
    const response = await this.fetchWithTimeout(
      buildUrl(this.baseUrl, '/embeddings'),
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ model: options.model || 'text-embedding-3-small', input: texts }),
      },
      options.timeout ?? 30_000
    )
    if (!response.ok) {
      throw new AIError(describeHttpError(response.status, await readErrorBody(response)), response.status)
    }
    const payload = (await response.json()) as {
      data?: Array<{ embedding?: number[]; index?: number }>
      error?: { message?: string }
    }
    if (payload.error?.message) throw new AIError(payload.error.message)
    const rows = payload.data || []
    const ordered = rows
      .slice()
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map(row => (Array.isArray(row.embedding) ? row.embedding : []))
    if (ordered.length !== texts.length || ordered.some(v => !v.length)) {
      throw new AIError('向量接口返回结果不完整')
    }
    const usageRaw = (payload as { usage?: { prompt_tokens?: number; total_tokens?: number } }).usage
    const chars = texts.reduce((sum, t) => sum + t.length, 0)
    const promptTokens = Math.max(0, Math.round(usageRaw?.prompt_tokens || Math.ceil(chars / 3)))
    const model = options.model || 'text-embedding-3-small'
    this.notifyUsage({
      kind: 'embedding',
      model,
      promptTokens,
      completionTokens: 0,
      totalTokens: Math.max(promptTokens, Math.round(usageRaw?.total_tokens || 0)),
      estimated: !usageRaw?.prompt_tokens,
    })
    return ordered
  }

  /**
   * 文生图（OpenAI 兼容 POST /images/generations）
   *
   * 中转站之间差异很大，这里做三件保命的事：
   * 1. 先要 b64_json；部分网关不认 response_format，400 且错误信息提到它时去掉重试一次
   * 2. b64 / url 两种返回都接（url 由调用方决定要不要下载成 dataURL）
   * 3. 没拿到图就报可读的中文错误，而不是把 JSON 解析异常抛给用户
   */
  async generateImage(prompt: string, options: GenerateImageOptions = {}): Promise<GeneratedImage> {
    const text = prompt.trim()
    if (!text) throw new AIError('请先描述你想要的配图')

    const model = options.model?.trim() || this.defaultModel
    const buildBody = (withFormat: boolean) => ({
      model,
      prompt: text,
      n: options.n ?? 1,
      ...(options.size ? { size: options.size } : {}),
      ...(withFormat ? { response_format: 'b64_json' } : {}),
    })

    const request = (withFormat: boolean) =>
      this.fetchWithTimeout(
        buildUrl(this.baseUrl, '/images/generations'),
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify(buildBody(withFormat)),
        },
        options.timeout ?? this.timeout,
        options.signal
      )

    let response = await request(true)
    if (response.status === 400) {
      const body = await readErrorBody(response)
      // 只有确实卡在 response_format 上才重试；尺寸/提示词不合规要原样报给用户
      if (/response_format|b64|unknown (field|parameter)/i.test(body)) {
        response = await request(false)
      } else {
        throw new AIError(describeHttpError(400, body), 400)
      }
    }

    if (!response.ok) {
      throw new AIError(describeHttpError(response.status, await readErrorBody(response)), response.status)
    }

    const payload = (await response.json()) as {
      data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }>
      images?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }>
      error?: { message?: string }
    }
    if (payload.error?.message) throw new AIError(payload.error.message)

    const first = payload.data?.[0] ?? payload.images?.[0]
    const b64 = first?.b64_json?.trim()
    const images = Math.max(1, options.n ?? 1)
    this.notifyUsage({
      kind: 'image',
      model,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimated: true,
      images,
    })
    if (b64) {
      return { dataUrl: base64ToDataUrl(b64), revisedPrompt: first?.revised_prompt, model, usage: { images } }
    }
    if (first?.url) {
      return { url: first.url, revisedPrompt: first?.revised_prompt, model, usage: { images } }
    }
    throw new AIError('生图接口没有返回图片，请确认所选模型支持 /images/generations')
  }

  /**
   * 连通性测试：发一条极短的请求
   *
   * 思考类模型（如 deepseek-v4.1-flash）在极小 max_tokens 下会把配额全花在思考上，
   * 正文为空、finish_reason=length —— 以前用 max_tokens=16，测试连接老是误报
   * 「模型返回了空内容」。现在给足预算（512），并允许只有思考没有正文也算连通。
   */
  async test(): Promise<{ ok: boolean; model: string; latency: number; sample?: string }> {
    const started = Date.now()
    const content = await this.chat(
      [
        { role: 'system', content: '你是一个连通性测试助手。' },
        { role: 'user', content: '只回复两个字：正常' },
      ],
      { maxTokens: 512, temperature: 0, allowEmptyContent: true }
    )
    return {
      ok: true,
      model: this.defaultModel,
      latency: Date.now() - started,
      sample: content.trim().slice(0, 50),
    }
  }
}

/**
 * base64 图片转 dataURL
 *
 * 接口不一定声明 mime，按文件头猜：PNG `iVBOR`、JPEG `/9j/`、WebP `UklGR`、GIF `R0lGOD`。
 */
function base64ToDataUrl(base64: string): string {
  if (/^data:/i.test(base64)) return base64
  let mime = 'image/png'
  if (base64.startsWith('/9j/')) mime = 'image/jpeg'
  else if (base64.startsWith('UklGR')) mime = 'image/webp'
  else if (base64.startsWith('R0lGOD')) mime = 'image/gif'
  return `data:${mime};base64,${base64}`
}

/**
 * 从模型输出中提取 JSON（兼容 ```json 包裹、前后多余文字）
 */
export function extractJSON<T>(text: string): T | null {
  const cleaned = text
    .replace(/^\uFEFF/, '')
    .replace(/```json/gi, '```')
    .trim()

  const fenced = cleaned.match(/```([\s\S]*?)```/)
  const candidate = fenced ? fenced[1] : cleaned

  const tryParse = (input: string): T | null => {
    try {
      return JSON.parse(input) as T
    } catch {
      return null
    }
  }

  const direct = tryParse(candidate.trim())
  if (direct) return direct

  // 截取第一个 { 或 [ 到最后一个 } 或 ]
  const start = candidate.search(/[[{]/)
  const endBrace = candidate.lastIndexOf('}')
  const endBracket = candidate.lastIndexOf(']')
  const end = Math.max(endBrace, endBracket)
  if (start >= 0 && end > start) {
    return tryParse(candidate.slice(start, end + 1))
  }
  return null
}
