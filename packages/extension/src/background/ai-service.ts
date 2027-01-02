/**
 * AI 服务：在 background 中调用大模型
 *
 * 好处：
 * - API Key 不会下发到 content script / 页面上下文
 * - 复用 service worker 的网络权限，无跨域限制
 */
import {
  OpenAICompatibleClient,
  OpenAIProcessor,
  htmlToMarkdown,
  normalizeBaseUrl,
  splitModelCatalog,
  type AIConfig,
  type ArticleTone,
  type ChatMessage,
  type DraftLength,
  type ModelCatalog,
  type RewriteMode,
  resolveKnowledgeRefs,
  resolveModel,
  aiFunctionOfTask,
  aiFunctionModel,
  type AICallUsage,
  type AIDefaultModels,
  type ModelCatalogLite,
  type AeoJudgeInput,
  type AeoScore,
  type AeoSimulateInput,
  type ArticleLength,
  type HotContext,
  type KnowledgeRef,
  type RetrievedContext,
  type ViralTemplate,
} from '@ugaeo/core'
import { recordUsage } from '../lib/usage/ledger'
import { queryFromText, retrieveForQuery } from '../lib/knowledge/search'
import { getAISettings, toAIConfig, type AISettings } from '../lib/ai-settings'
import { createLogger } from '../lib/logger'
import { REMOTE_AI_DEFAULTS_KEY } from '../lib/remote-config'

const logger = createLogger('AIService')

export interface AITaskBase {
  /** 覆盖默认模型（用于「选择不同模型」） */
  model?: string
  temperature?: number
  /** v4：是否使用本地知识库（默认 true） */
  useKnowledge?: boolean
  /** v4 M6：关联的内容项目（算力账本按项目归集） */
  projectId?: string
  /** v5.1：知识库自定义引用范围（字段缺省 = 全部品牌资料 + 品牌档案） */
  knowledgeScope?: { mode: 'all' | 'none' | 'selected'; docIds?: string[]; includeProfile?: boolean }
}

export type AITask =
  | ({ type: 'title'; title: string; platform: string; /** 平台标题上限，超了会被拒 */ maxLen?: number } & AITaskBase)
  | ({ type: 'summary'; content: string; maxLength?: number } & AITaskBase)
  | ({ type: 'tags'; content: string; platform: string } & AITaskBase)
  | ({
      type: 'adapt'
      content: string
      title?: string
      targetPlatform: string
      targetPlatformName?: string
      sourcePlatform?: string
    } & AITaskBase)
  | ({
      /**
       * 自动发布计划：一次产出该平台的标题 / 摘要 / 标签
       *
       * 自动发布一次要覆盖十几个平台，分开问「标题、摘要、标签」三遍会等三倍时间，
       * 所以合成一个任务；解析失败时返回 null，调用方退回规则标题。
       */
      type: 'brief'
      title: string
      content: string
      platform: string
      platformName?: string
      titleMax?: number
      tagCount?: number
      summaryMax?: number
      styleHint?: string
    } & AITaskBase)
  | ({
      /** 正文加工：润色 / 扩写 / 精简 */
      type: 'rewrite'
      content: string
      mode: RewriteMode
      title?: string
    } & AITaskBase)
  | ({
    /**
     * 从标题 / 提示词生成整篇稿（编辑器 AI 文案框）
     *
     * 一次产出标题 / 摘要 / 标签 / Markdown 正文，避免生成完再补三次请求。
     */
    type: 'draft'
    prompt: string
    title?: string
    length?: DraftLength
  } & AITaskBase)
  | ({
      /**
       * 带插图的整篇文章（创作页「文章」模式的流水线）
       *
       * 只出文字与配图提示词；图片由页面逐张调用 type:'image' 生成，
       * 这样生图慢/失败都不会拖住整篇文字。
       */
      type: 'illustrated'
      topic: string
      audience?: string
      tone?: ArticleTone
      sections?: number
      /** v5.2：套用的写作模板（只传公式与类型，模板本体留在项目 meta） */
      template?: { name: string; kind?: ViralTemplate['kind']; formula: string; example?: string }
      /** v5.2：热点上下文 */
      hotContext?: HotContext
      /** v5.2：目标平台 id */
      platform?: string
      /** v5.2：篇幅 */
      length?: ArticleLength
      /** v5.2：是否要 3 个标题候选 */
      titles?: boolean
      /** v5.2：按大纲重写时传入的大纲（每项「小节标题：要点1；要点2」） */
      outline?: string[]
    } & AITaskBase)
  | ({
      /** v5.2：先看大纲（3~6 节 + 要点 + 结尾 CTA） */
      type: 'articleOutline'
      topic: string
      title?: string
      template?: { name: string; kind?: ViralTemplate['kind']; formula: string; example?: string }
      platform?: string
      hotContext?: HotContext
    } & AITaskBase)
  | ({ type: 'brandProfile'; sourceText: string } & AITaskBase)
  | ({ type: 'leadExtract'; text: string; projectTitle?: string; platform?: string } & AITaskBase)
  | ({ type: 'weeklyReview'; digest: string } & AITaskBase)
  | ({ type: 'aeoSimulate'; contentType: 'article' | 'imagetext'; title: string; summary?: string; body: string; brandName?: string } & AITaskBase)
  | ({ type: 'judge'; contentType: 'article' | 'imagetext'; title: string; summary?: string; body: string; brandName?: string; ruleScore?: AeoScore } & AITaskBase)
  | ({ type: 'revise'; content: string; title?: string; issues: Array<{ message: string; dim?: string }> } & AITaskBase)
  | ({ /** v5.1：AI 推荐选题（基于热点 / 品牌 / 资料缺口 / 线索问题 / 历史高表现） */
      type: 'viralTopics'
      hotTitles: string[]
      /** 用户在选题库里填的方向 / 关键词（未提交的输入框内容也带上） */
      topicSeed?: string
      brand?: string
      gaps?: string[]
      leadQuestions?: string[]
      highPerformers?: string[]
    } & AITaskBase)
  | ({ /** v5.1：拆解我的高表现内容 → 结构与标题模板 */
      type: 'viralExtract'
      title: string
      markdown: string
      views?: number
      likes?: number
      leads?: number
      platform?: string
    } & AITaskBase)
  | ({
      /** 图文（图片 + 文案）策划：标题 / 文案 / 话题 / 每页要点与画面描述 */
      type: 'imagetext'
      topic: string
      pages?: number
      style: string
      audience?: string
    } & AITaskBase)
  | ({
      /** AI 配图：走生图模型 + /images/generations */
      type: 'image'
      prompt: string
      size?: string
    } & AITaskBase)
  | ({
      /**
       * 通用多轮对话（控制台「AI 对话」页）
       *
       * 和上面那些任务不同：它们各自有固定提示词与结构化输出，这里要的是
       * 原样保留上下文自由对话，所以直接走 client.chat，不经过 processor。
       */
      type: 'chat'
      messages: Array<{ role: 'user' | 'assistant'; content: string }>
      /** 覆盖默认人设 */
      system?: string
      maxTokens?: number
    } & AITaskBase)

/** 生图结果：统一给 dataURL，编辑器直接内联进正文，不依赖图床 */
export interface AIImageResult {
  dataUrl: string
  model: string
  revisedPrompt?: string
}

export interface AIResponse<T> {
  ok: boolean
  data?: T
  error?: string
  /** v4：本次生成用到的知识块引用（用于内容项目的「引用资料」与回报） */
  meta?: { knowledgeRefs?: KnowledgeRef[] }
}

async function readRemoteAIDefaults(): Promise<Partial<AIDefaultModels> | null> {
  try {
    const stored = await chrome.storage.local.get(REMOTE_AI_DEFAULTS_KEY)
    const value = stored[REMOTE_AI_DEFAULTS_KEY]
    return value && typeof value === 'object' ? (value as Partial<AIDefaultModels>) : null
  } catch {
    return null
  }
}

/** 最近一次「拉取模型」分好类的模型库（档位默认模型据此挑在架的最新款） */
export const MODEL_LIBRARY_CACHE_KEY = 'modelLibraryCache'

interface ModelLibraryCache {
  chat: string[]
  image: string[]
  fetchedAt: number
}

async function readModelLibraryCache(): Promise<ModelCatalogLite | null> {
  try {
    const stored = await chrome.storage.local.get(MODEL_LIBRARY_CACHE_KEY)
    const value = stored[MODEL_LIBRARY_CACHE_KEY] as Partial<ModelLibraryCache> | undefined
    if (!value || typeof value !== 'object') return null
    const chat = Array.isArray(value.chat) ? value.chat.filter((id): id is string => typeof id === 'string') : []
    const image = Array.isArray(value.image) ? value.image.filter((id): id is string => typeof id === 'string') : []
    if (!chat.length && !image.length) return null
    return { chat, image }
  } catch {
    return null
  }
}

/**
 * 组装请求配置（M6 / v2.14：按档位路由模型；v2.17：支持分功能指定模型）
 *
 * 优先级：任务显式 model > 分功能模型（设置 → AI 设置 → 分功能模型）
 *        > 高级全局手动模型（文本）/ 生图模型（生图）> 档位默认（有模型库时挑在架最新款）。
 * 分功能模型按 `AI_FUNCTIONS` 分组，任务类型到分组的映射在 core 的 `aiFunctionOfTask`。
 */
function configFrom(
  settings: AISettings,
  task?: AITaskBase,
  opts: { taskType?: string; defaults?: Partial<AIDefaultModels> | null; catalog?: ModelCatalogLite | null } = {}
): AIConfig {
  const base = toAIConfig(settings)
  const taskType = opts.taskType || 'chat'
  const fnId = aiFunctionOfTask(taskType)
  const fnModel = aiFunctionModel(settings.taskModels, fnId)
  let resolved: string
  if (taskType === 'image') {
    resolved =
      fnModel ||
      settings.imageModel?.trim() ||
      resolveModel({ taskType, tier: settings.modelTier, defaults: opts.defaults, catalog: opts.catalog })
  } else if (taskType === 'embedding') {
    resolved =
      fnModel ||
      resolveModel({ taskType, tier: settings.modelTier, defaults: opts.defaults, catalog: opts.catalog })
  } else {
    resolved =
      fnModel ||
      resolveModel({
        taskType,
        tier: settings.modelTier,
        defaults: opts.defaults,
        catalog: opts.catalog,
        override: settings.manualModel?.trim() || undefined,
      })
  }
  return {
    ...base,
    model: task?.model || resolved || base.model,
    temperature: task?.temperature ?? base.temperature,
  }
}

/**
 * 配置是否齐全
 *
 * 生图任务要用「生图模型」，不能拿文本模型去糊（大多数中转站会直接 400）。
 */
function ensureReady(settings: AISettings, kind: 'text' | 'image'): string | null {
  if (!settings.apiKey?.trim()) return '尚未填写 API Key，请到「设置 → AI 设置」填入 API Key 即可使用 AI 全部能力'
  if (!settings.enabled) return 'AI 能力未开启，请到「设置 → AI 设置」保存一次 API Key 即可自动开启'
  // M6：模型由路由自动选择（高级才手动指定），这里只校验开关与 Key
  return null
}

/**
 * 拉取模型列表（允许用尚未保存的配置直接测试）
 */
export async function listModels(params?: {
  baseUrl?: string
  apiKey?: string
}): Promise<AIResponse<string[]>> {
  try {
    const settings = await getAISettings()
    const client = new OpenAICompatibleClient({
      baseUrl: params?.baseUrl?.trim() || settings.baseUrl,
      apiKey: params?.apiKey?.trim() || settings.apiKey,
      model: settings.model,
    })
    const models = await client.listModels()
    const ids = models.map(m => m.id)
    logger.info(`Loaded ${ids.length} models from ${normalizeBaseUrl(params?.baseUrl || settings.baseUrl)}`)
    return { ok: true, data: ids }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

/**
 * 连通性测试
 */
export async function testConnection(params?: {
  baseUrl?: string
  apiKey?: string
  model?: string
}): Promise<AIResponse<{ model: string; latency: number; sample?: string }>> {
  try {
    const settings = await getAISettings()
    const client = new OpenAICompatibleClient({
      baseUrl: params?.baseUrl?.trim() || settings.baseUrl,
      apiKey: params?.apiKey?.trim() || settings.apiKey,
      model: params?.model?.trim() || settings.model,
    })
    const result = await client.test()
    return { ok: true, data: { model: result.model, latency: result.latency, sample: result.sample } }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

/**
 * 拉取模型库并分好类
 *
 * 设置页要两个下拉（文本模型 / 生图模型），所以一次拉取就分好组：
 * 网关给了 `supported_endpoint_types` 就按声明分，没给就按名称规则兜底，
 * 并把「有没有元信息」一起返回，让界面能说清分类可信度。
 */
export async function listModelLibrary(params?: {
  baseUrl?: string
  apiKey?: string
}): Promise<AIResponse<ModelCatalog>> {
  try {
    const settings = await getAISettings()
    const baseUrl = params?.baseUrl?.trim() || settings.baseUrl
    const client = new OpenAICompatibleClient({
      baseUrl,
      apiKey: params?.apiKey?.trim() || settings.apiKey,
      model: settings.model,
    })

    const models = await client.listModels()
    const catalog = splitModelCatalog(
      models.map(model => ({ id: model.id, supported_endpoint_types: model.endpoints }))
    )
    logger.info(
      `Model library: ${catalog.total} total · chat ${catalog.chat.length} · image ${catalog.image.length} · meta=${catalog.metaAvailable} · ${normalizeBaseUrl(baseUrl)}`
    )
    // 缓存分组结果：档位默认模型据此挑在架的最新款；UI 重开设置页也能直接回显列表
    await chrome.storage.local
      .set({ [MODEL_LIBRARY_CACHE_KEY]: { chat: catalog.chat, image: catalog.image, fetchedAt: Date.now() } })
      .catch(() => undefined)
    return { ok: true, data: catalog }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

const BASE64_CHUNK = 0x8000

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK))
  }
  return btoa(binary)
}

/**
 * 把接口返回的图片地址下载成 dataURL
 *
 * 为什么不直接把 URL 塞进正文：多数中转站的图片地址是带签名的临时链接，
 * 几个小时就失效，平台审核时抓到的是裂图；而且不少 CDN 有防盗链。
 */
async function downloadAsDataUrl(url: string): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) {
      throw new Error(`下载生成的图片失败（HTTP ${response.status}）`)
    }
    const type = response.headers.get('content-type') || 'image/png'
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (!bytes.length) throw new Error('下载到的图片是空的')
    return `data:${type.split(';')[0]};base64,${bytesToBase64(bytes)}`
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw new Error('下载生成的图片超时')
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 通用对话的默认人设
 *
 * 这个页面是给「想写点什么但还没想清楚」用的：选题、起标题、列大纲、改稿都要能接。
 * 明确要求 Markdown，因为回复会直接被贴进正文。
 */
const CHAT_SYSTEM = `你是 UG·AEO 的中文内容创作助手，服务对象是在多平台发布内容的作者。

回答要求：
- 中文，直接给结果，不写「好的，我来帮你」这类开场白
- 需要正文、大纲、标题列表时用 Markdown（## 小标题、有序/无序列表），便于直接贴进编辑器
- 用户没说平台时默认按公众号 / 知乎的阅读习惯写；说了平台就按那个平台的调性
- 不确定的信息不要编，直接问用户或说明需要什么信息`

/**
 * 组装对话消息
 *
 * 单独抽出来是为了能脱离网络单测：system 用调用方给的还是默认人设、
 * 空内容会不会被塞进去，这两点是「对话突然失忆 / 报 400」的常见原因。
 */
export function buildChatMessages(task: {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
  system?: string
}): ChatMessage[] {
  return [
    { role: 'system', content: task.system?.trim() || CHAT_SYSTEM },
    ...task.messages
      .filter(message => message.content?.trim())
      .map(message => ({ role: message.role, content: message.content })),
  ]
}

/**
 * 文本向量（供知识库检索使用；无 Key 或网关不支持时返回错误，调用方降级 BM25）
 */
export async function runEmbed(input: { texts: string[]; model?: string }): Promise<AIResponse<number[][]>> {
  const settings = await getAISettings()
  const notReady = ensureReady(settings, 'text')
  if (notReady) return { ok: false, error: notReady }
  const defaults = await readRemoteAIDefaults()
  const catalog = await readModelLibraryCache()
  try {
    const pending: Array<Promise<unknown>> = []
    const config = configFrom(settings, undefined, { taskType: 'embedding', defaults, catalog })
    config.onUsage = (usage: AICallUsage) => {
      pending.push(
        recordUsage({
          taskType: 'embedding',
          model: usage.model,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          totalTokens: usage.totalTokens,
          source: 'official',
        }).catch(() => undefined)
      )
    }
    const client = new OpenAICompatibleClient(config)
    const vectors = await client.embed(input.texts, { model: input.model })
    await Promise.allSettled(pending)
    return { ok: true, data: vectors }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

/**
 * 执行 AI 任务
 */
export async function runAITask(task: AITask): Promise<AIResponse<unknown>> {
  const settings = await getAISettings()
  const notReady = ensureReady(settings, task.type === 'image' ? 'image' : 'text')
  if (notReady) return { ok: false, error: notReady }
  const defaults = await readRemoteAIDefaults()
  const catalog = await readModelLibraryCache()
  const pendingUsage: Array<Promise<unknown>> = []
  const usageCollector = (usage: AICallUsage) => {
    pendingUsage.push(
      recordUsage({
        taskType: task.type,
        model: usage.model,
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
        totalTokens: usage.totalTokens,
        ...(usage.images ? { imageCount: usage.images } : {}),
        ...(task.projectId ? { projectId: task.projectId } : {}),
        source: 'official',
      }).catch(() => undefined)
    )
  }

  // 生图走独立接口（/images/generations），不经过 chat 处理器
  if (task.type === 'image') {
    try {
      const client = new OpenAICompatibleClient({ ...configFrom(settings, task, { taskType: 'image', defaults, catalog }), onUsage: usageCollector })
      const image = await client.generateImage(task.prompt, { size: task.size })
      const dataUrl = image.dataUrl ?? (image.url ? await downloadAsDataUrl(image.url) : '')
      if (!dataUrl) return { ok: false, error: '生图接口没有返回可用的图片' }

      const result: AIImageResult = {
        dataUrl,
        model: image.model,
        ...(image.revisedPrompt ? { revisedPrompt: image.revisedPrompt } : {}),
      }
      logger.info(`Image generated by ${image.model} (${Math.round(dataUrl.length / 1024)} KB)`)
      return { ok: true, data: result }
    } catch (error) {
      logger.warn('AI image failed:', (error as Error).message)
      return { ok: false, error: (error as Error).message }
    }
  }

  // 通用对话同样绕过 processor：那边是面向具体任务的固定提示词
  if (task.type === 'chat') {
    try {
      const client = new OpenAICompatibleClient({ ...configFrom(settings, task, { taskType: 'chat', defaults, catalog }), onUsage: usageCollector })
      const text = await client.chat(buildChatMessages(task), {
        maxTokens: task.maxTokens ?? 3000,
        // 长文生成不设 30 秒的话，接口默认超时会把还没写完的请求掐掉
        timeout: 180_000,
      })
      if (!text.trim()) return { ok: false, error: 'AI 没有返回内容，换个说法再试' }
      logger.info(`Chat replied ${text.length} chars`)
      return { ok: true, data: text }
    } catch (error) {
      logger.warn('AI chat failed:', (error as Error).message)
      return { ok: false, error: (error as Error).message }
    }
  }

  // v4：生成类任务自动检索本地知识库（资料/品牌档案）；无资料时不注入、不报错
  // v5.1：knowledgeScope 可指定「不用 / 只用某几篇 / 是否带品牌档案」
  const knowledgeScope = task.knowledgeScope
  let knowledge: RetrievedContext | undefined
  const scopeEmptySelected = knowledgeScope?.mode === 'selected' && !(knowledgeScope.docIds?.length)
  if (task.useKnowledge !== false && knowledgeScope?.mode !== 'none' && !scopeEmptySelected && task.type !== 'viralTopics' && task.type !== 'viralExtract') {
    let queryText = ''
    if (task.type === 'illustrated') queryText = [task.topic, task.audience].filter(Boolean).join(' ')
    else if (task.type === 'imagetext') queryText = [task.topic, task.audience].filter(Boolean).join(' ')
    else if (task.type === 'draft') queryText = [task.prompt, task.title].filter(Boolean).join(' ')
    else if (task.type === 'title') queryText = [task.title, task.platform].join(' ')
    else if (task.type === 'summary' || task.type === 'tags') queryText = task.content.slice(0, 1200)
    else if (task.type === 'adapt') queryText = [task.title, task.content.slice(0, 800)].filter(Boolean).join(' ')
    else if (task.type === 'rewrite') queryText = [task.title, task.content.slice(0, 800)].filter(Boolean).join(' ')
    else if (task.type === 'brief') queryText = [task.title, task.content.slice(0, 800)].filter(Boolean).join(' ')
    else if (task.type === 'articleOutline') queryText = [task.topic, task.title, task.platform].filter(Boolean).join(' ')
    if (queryText.trim()) {
      try {
        const result = await retrieveForQuery(
          queryFromText(queryText, {
            type: task.type === 'imagetext' ? 'imagetext' : 'article',
            ...(knowledgeScope?.mode === 'selected' && knowledgeScope.docIds?.length
              ? { docIds: knowledgeScope.docIds }
              : {}),
            ...(knowledgeScope?.includeProfile === false ? { includeProfile: false } : {}),
          })
        )
        if (result.context.blocks.length || result.context.brand) knowledge = result.context
      } catch {
        // 知识库读取失败不阻塞生成
      }
    }
  }
  const metaFor = (usedRefIds?: string[]): AIResponse<unknown>['meta'] | undefined => {
    if (!knowledge) return undefined
    const refs = usedRefIds?.length
      ? resolveKnowledgeRefs(knowledge, usedRefIds)
      : resolveKnowledgeRefs(knowledge, undefined, 'injected')
    return refs.length ? { knowledgeRefs: refs } : undefined
  }

  let processor: OpenAIProcessor
  try {
    processor = new OpenAIProcessor({ ...configFrom(settings, task, { taskType: task.type, defaults, catalog }), onUsage: usageCollector })
  } catch (error) {
    return { ok: false, error: `AI 配置无效：${(error as Error).message}` }
  }

  try {
    switch (task.type) {
      case 'title': {
        const titles = await processor.optimizeTitle(task.title, task.platform, task.maxLen, knowledge)
        const meta = metaFor()
        return { ok: true, data: titles, ...(meta ? { meta } : {}) }
      }
      case 'summary': {
        const summary = await processor.generateSummary(task.content, task.maxLength ?? 200, knowledge)
        const meta = metaFor()
        return { ok: true, data: summary, ...(meta ? { meta } : {}) }
      }
      case 'tags': {
        const tags = await processor.suggestTags(task.content, task.platform, knowledge)
        const meta = metaFor()
        return { ok: true, data: tags, ...(meta ? { meta } : {}) }
      }
      case 'brief': {
        if (!processor.planPublish) {
          return { ok: false, error: '当前 AI 实现不支持发布计划' }
        }
        const brief = await processor.planPublish({
          title: task.title,
          content: task.content,
          platformId: task.platform,
          platformName: task.platformName || task.platform,
          titleMax: task.titleMax,
          tagCount: task.tagCount,
          summaryMax: task.summaryMax,
          styleHint: task.styleHint,
        }, knowledge)
        if (!brief) return { ok: false, error: 'AI 未能生成发布计划' }
        const meta = metaFor()
        return { ok: true, data: brief, ...(meta ? { meta } : {}) }
      }
      case 'adapt': {
        // 优先使用 Markdown 原文；只有 HTML 时先转换，保证模型看到的是结构化文本
        const looksLikeHtml = /<\/?(p|div|section|h[1-6]|ul|ol|li|img|br|pre|table)\b/i.test(task.content)
        const content = looksLikeHtml ? htmlToMarkdown(task.content) : task.content
        const markdown = await processor.adaptContent(
          content,
          task.sourcePlatform || 'unknown',
          task.targetPlatform,
          { title: task.title, platformName: task.targetPlatformName },
          knowledge
        )
        const meta = metaFor()
        return { ok: true, data: markdown, ...(meta ? { meta } : {}) }
      }
      case 'rewrite': {
        // 与 adapt 一样，统一让模型看到 Markdown，避免 HTML 噪声影响改写质量
        const looksLikeHtml = /<\/?(p|div|section|h[1-6]|ul|ol|li|img|br|pre|table)\b/i.test(task.content)
        const content = looksLikeHtml ? htmlToMarkdown(task.content) : task.content
        const rewritten = await processor.rewriteContent(content, task.mode, { title: task.title }, knowledge)
        const meta = metaFor()
        return { ok: true, data: rewritten, ...(meta ? { meta } : {}) }
      }
      case 'draft': {
        if (!processor.generateDraft) {
          return { ok: false, error: '当前 AI 实现不支持一键成稿' }
        }
        const draft = await processor.generateDraft({
          prompt: task.prompt,
          title: task.title,
          length: task.length,
          ...(knowledge ? { knowledge } : {}),
        })
        const meta = metaFor(draft.usedRefIds)
        return { ok: true, data: draft, ...(meta ? { meta } : {}) }
      }
      case 'illustrated': {
        if (!processor.generateIllustrated) {
          return { ok: false, error: '当前 AI 实现不支持带图文章生成' }
        }
        const result = await processor.generateIllustrated({
          topic: task.topic,
          audience: task.audience,
          tone: task.tone,
          sections: task.sections,
          ...(task.template ? { template: task.template } : {}),
          ...(task.hotContext ? { hotContext: task.hotContext } : {}),
          ...(task.platform ? { platform: task.platform } : {}),
          ...(task.length ? { length: task.length } : {}),
          ...(task.titles ? { titles: true } : {}),
          ...(task.outline?.length ? { outline: task.outline } : {}),
          ...(knowledge ? { knowledge } : {}),
        })
        const meta = metaFor(result.usedRefIds)
        return { ok: true, data: result, ...(meta ? { meta } : {}) }
      }
      case 'articleOutline': {
        const outline = await processor.generateArticleOutline({
          topic: task.topic,
          title: task.title,
          ...(task.template ? { template: task.template } : {}),
          ...(task.platform ? { platform: task.platform } : {}),
          ...(task.hotContext ? { hotContext: task.hotContext } : {}),
          ...(knowledge ? { knowledge } : {}),
        })
        const meta = metaFor()
        return { ok: true, data: outline, ...(meta ? { meta } : {}) }
      }
      case 'brandProfile': {
        const profile = await processor.generateBrandProfile(task.sourceText)
        return { ok: true, data: profile }
      }
      case 'leadExtract': {
        const lead = await processor.extractLead(task.text, {
          projectTitle: task.projectTitle,
          platform: task.platform,
        })
        return { ok: true, data: lead }
      }
      case 'weeklyReview': {
        const review = await processor.generateWeeklyReview(task.digest)
        return { ok: true, data: review }
      }
      case 'aeoSimulate': {
        // 图文与长文统一用纯文本正文（图文由调用方拼成逐页文字），提示词只关心可引用性
        const input: AeoSimulateInput = {
          type: task.contentType,
          title: task.title,
          summary: task.summary,
          markdown: task.body,
          brandName: task.brandName,
        }
        const result = await processor.simulateAeo(input)
        return { ok: true, data: result }
      }
      case 'judge': {
        const input: AeoJudgeInput = {
          type: task.contentType,
          title: task.title,
          summary: task.summary,
          body: task.body,
          brandName: task.brandName,
          ruleScore: task.ruleScore,
        }
        const result = await processor.judgeAeo(input)
        return { ok: true, data: result }
      }
      case 'revise': {
        const markdown = await processor.reviseContent({
          title: task.title,
          content: task.content,
          issues: task.issues,
        })
        return { ok: true, data: markdown }
      }
      case 'viralTopics': {
        const ideas = await processor.generateViralTopics({
          hotTitles: task.hotTitles || [],
          ...(task.topicSeed ? { topicSeed: task.topicSeed } : {}),
          brand: task.brand,
          gaps: task.gaps,
          leadQuestions: task.leadQuestions,
          highPerformers: task.highPerformers,
        })
        return { ok: true, data: ideas }
      }
      case 'viralExtract': {
        const templates = await processor.generateViralExtract({
          title: task.title,
          markdown: task.markdown,
          views: task.views,
          likes: task.likes,
          leads: task.leads,
          platform: task.platform,
        })
        return { ok: true, data: templates }
      }
      case 'imagetext': {
        if (!processor.generateImageText) {
          return { ok: false, error: '当前 AI 实现不支持图文策划' }
        }
        const result = await processor.generateImageText(
          { topic: task.topic, pages: task.pages, audience: task.audience, ...(knowledge ? { knowledge } : {}) },
          task.style,
        )
        const meta = metaFor(result.usedRefIds)
        return { ok: true, data: result, ...(meta ? { meta } : {}) }
      }
      default:
        return { ok: false, error: '未知的 AI 任务类型' }
    }
  } catch (error) {
    logger.error('AI task failed:', task.type, error)
    return { ok: false, error: (error as Error).message }
  } finally {
    if (pendingUsage.length) await Promise.allSettled(pendingUsage)
  }
}
