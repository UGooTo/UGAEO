/**
 * OpenAI 兼容 AI 处理器
 *
 * 实现 AIProcessor 接口，所有能力都通过中转站的 /chat/completions 完成。
 */
import type { AIProcessor } from './index'
import {
  OpenAICompatibleClient,
  extractJSON,
  normalizeBaseUrl,
  type AIConfig,
} from './client'
import {
  parsePublishBrief,
  publishBriefPrompt,
  type PublishBrief,
  type PublishBriefInput,
} from './publish-brief'
import { draftPrompt, parseDraft, type DraftInput, type DraftResult } from './draft'
import {
  articlePipelinePrompt,
  parseArticlePipeline,
  type ArticlePipelineInput,
  type ArticlePipelineResult,
} from './illustrated'
import {
  articleOutlinePrompt,
  parseArticleOutline,
  type ArticleOutlineInput,
  type ArticleOutlineResult,
} from './outline'
import {
  imageTextPrompt,
  parseImageText,
  type ImageTextInput,
  type ImageTextResult,
} from '../compose/imagetext'
import { brandProfilePrompt, parseBrandProfile } from './brand-profile'
import { leadExtractPrompt, parseLeadExtract, type LeadExtractResult } from './lead'
import { parseWeeklyReview, weeklyReviewPrompt, type WeeklyReviewParsed } from './weekly-review'
import { aeoSimulatePrompt, parseAeoSimulate, type AeoSimulateInput, type AeoSimulateResult } from '../aeo/simulate'
import { aeoJudgePrompt, aeoRevisePrompt, parseAeoJudge, type AeoJudgeInput, type AeoJudgeResult } from '../aeo/judge'
import { buildKnowledgePrompt } from '../knowledge/context'
import { viralExtractPrompt, viralTopicsPrompt } from '../viral/prompts'
import { parseViralExtract, parseViralTopics } from '../viral/parse'
import type { ViralExtractInput, ViralExtractTemplate, ViralTopicIdea, ViralTopicsInput } from '../viral/types'
import type { RetrievedContext } from '../knowledge/types'
import type { BrandProfile } from '../knowledge/types'
import {
  SYSTEM_EDITOR,
  REWRITE_MODES,
  adaptPrompt,
  platformStyleHint,
  rewritePrompt,
  summaryPrompt,
  tagsPrompt,
  titlePrompt,
  type RewriteMode,
} from './prompts'

const MAX_PROMPT_CHARS = 24_000

function withKnowledge(prompt: string, knowledge?: RetrievedContext): string {
  const extra = buildKnowledgePrompt(knowledge)
  return extra ? `${prompt}\n\n${extra}` : prompt
}

/**
 * 去掉 HTML 标签，压缩空白
 */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\/(p|div|section|h[1-6]|li|tr|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function truncate(text: string, max = MAX_PROMPT_CHARS): string {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n\n…（正文过长，已截断）`
}

export interface AdaptOptions {
  /** 文章标题，帮助模型理解上下文 */
  title?: string
  /** 平台展示名，用于提示词 */
  platformName?: string
  /** 来源平台 */
  sourcePlatform?: string
}

/**
 * OpenAI 兼容 AI 处理器
 */
export class OpenAIProcessor implements AIProcessor {
  readonly client: OpenAICompatibleClient

  constructor(config: AIConfig) {
    this.client = new OpenAICompatibleClient({
      ...config,
      baseUrl: normalizeBaseUrl(config.baseUrl),
    })
  }

  async optimizeTitle(title: string, platform: string, maxLen?: number, knowledge?: RetrievedContext): Promise<string[]> {
    try {
      const raw = await this.client.chat(
        [
          { role: 'system', content: SYSTEM_EDITOR },
          { role: 'user', content: withKnowledge(titlePrompt(title, platform, 5, maxLen), knowledge) },
        ],
        { temperature: 0.9, maxTokens: 800 }
      )
      const parsed = extractJSON<{ titles?: string[] }>(raw)
      const titles = (parsed?.titles || []).map(t => String(t).trim()).filter(Boolean)
      return titles.length > 0 ? titles.slice(0, 5) : [title]
    } catch {
      // 标题优化失败不应阻塞同步流程
      return [title]
    }
  }

  async generateSummary(content: string, maxLength = 200, knowledge?: RetrievedContext): Promise<string> {
    try {
      const raw = await this.client.chat(
        [
          { role: 'system', content: SYSTEM_EDITOR },
          { role: 'user', content: withKnowledge(summaryPrompt(truncate(htmlToPlainText(content), 6000), maxLength), knowledge) },
        ],
        { temperature: 0.4, maxTokens: 500 }
      )
      const parsed = extractJSON<{ summary?: string }>(raw)
      const summary = (parsed?.summary || raw || '').trim()
      return summary.slice(0, maxLength)
    } catch {
      const text = htmlToPlainText(content)
      return text.length <= maxLength ? text : `${text.slice(0, maxLength - 3)}...`
    }
  }

  async suggestTags(content: string, platform: string, knowledge?: RetrievedContext): Promise<string[]> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: withKnowledge(tagsPrompt(truncate(htmlToPlainText(content), 6000), platform), knowledge) },
      ],
      { temperature: 0.3, maxTokens: 400 }
    )
    const parsed = extractJSON<{ tags?: string[] }>(raw)
    if (parsed?.tags?.length) {
      return parsed.tags.map(t => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 8)
    }
    // 兜底：按行/逗号切分
    return raw
      .split(/[\n,，、]/)
      .map(t => t.replace(/^[-*\d.\s#]+/, '').trim())
      .filter(t => t.length >= 2 && t.length <= 12)
      .slice(0, 8)
  }

  /**
   * 自动发布计划：标题 / 摘要 / 标签一次问完
   *
   * 为什么合并成一次：分开问三次要等三个来回，同步一整轮会明显变慢；
   * 而且标题和标签分开生成经常互相打架（标题说 A，标签全是 B）。
   */
  async planPublish(input: PublishBriefInput, knowledge?: RetrievedContext): Promise<PublishBrief | null> {
    try {
      const raw = await this.client.chat(
        [
          { role: 'system', content: SYSTEM_EDITOR },
          {
            role: 'user',
            content: withKnowledge(publishBriefPrompt({
              ...input,
              content: truncate(input.content, 8000),
            }), knowledge),
          },
        ],
        { temperature: 0.6, maxTokens: 700 }
      )
      return parsePublishBrief(raw, {
        title: input.title,
        titleMax: input.titleMax,
        tagCount: input.tagCount,
      })
    } catch {
      // 自动发布不能因为模型挂了就停：调用方会退回规则标题
      return null
    }
  }

  /**
   * 从标题 / 提示词生成整篇稿子
   *
   * 编辑器「AI 文案」框用：一次调用同时给出标题、摘要、标签与 Markdown 正文，
   * 避免生成完正文再补三次请求（用户等不起，也白花 token）。
   */
  async generateDraft(input: DraftInput): Promise<DraftResult> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: draftPrompt(input) },
      ],
      // 长 JSON 在不同模型上可能要 40~90s，超时给足 180s（不增加耗时，只避免半路被掐）
      { temperature: 0.8, maxTokens: 4096, timeout: 180_000 }
    )

    const result = parseDraft(raw, input.title || input.prompt)
    if (!result) {
      throw new Error('AI 没有返回可用的文稿，请重试或更换文本模型')
    }
    return result
  }

  /**
   * 带插图的整篇文章
   *
   * 一次请求拿全文 + 配图提示词：扩展里每次请求 10~30s，分段生成会让用户等到放弃。
   * 配图不在这里生，调用方逐张调用生图模型并插入正文，失败一张不影响全文。
   */
  async generateIllustrated(input: ArticlePipelineInput): Promise<ArticlePipelineResult> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: articlePipelinePrompt(input) },
      ],
      { temperature: 0.8, maxTokens: 8192, timeout: 180_000 }
    )

    const result = parseArticlePipeline(raw)
    if (!result) {
      throw new Error('AI 没有返回可用的文章，请重试或换一个文本模型')
    }
    return result
  }

  /** v5.2：先看大纲（3~6 节 + 要点 + 结尾 CTA，可编辑后再按大纲重写） */
  async generateArticleOutline(input: ArticleOutlineInput): Promise<ArticleOutlineResult> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: articleOutlinePrompt(input) },
      ],
      { temperature: 0.6, maxTokens: 1600 }
    )
    const result = parseArticleOutline(raw)
    if (!result) {
      throw new Error('AI 没有返回可用的大纲，请重试')
    }
    return result
  }

  /**
   * 图文（图片 + 文案）策划
   *
   * 与 generateDraft 的区别：产出的是「每页一句话」而不是长文，
   * 篇幅上限压得很紧（每页 34 字），因为字要印在图片上。
   */
  async generateImageText(input: ImageTextInput, style: string): Promise<ImageTextResult> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: imageTextPrompt({ ...input, style }) },
      ],
      { temperature: 0.85, maxTokens: 3000, timeout: 180_000 }
    )

    const result = parseImageText(raw, style)
    if (!result) {
      throw new Error('AI 没有返回可用的图文方案，请重试或换一个主题')
    }
    return result
  }

  /** v4：从品牌原始资料整理品牌档案（草稿，由用户确认保存） */
  async generateBrandProfile(sourceText: string): Promise<Partial<BrandProfile>> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: brandProfilePrompt(sourceText) },
      ],
      { temperature: 0.2, maxTokens: 2000 }
    )
    const profile = parseBrandProfile(raw)
    if (!profile) throw new Error('AI 没有返回可用的品牌档案，请重试')
    return profile
  }

  /** v4 M5：从咨询文本抽取结构化线索（light 模型，maxTokens 600） */
  async extractLead(text: string, context?: { projectTitle?: string; platform?: string }): Promise<LeadExtractResult> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: leadExtractPrompt(text, context) },
      ],
      { temperature: 0.1, maxTokens: 600 }
    )
    const parsed = parseLeadExtract(raw)
    if (!parsed) throw new Error('AI 没有返回可用的线索信息，可手工填写')
    return parsed
  }

  /** v4 M5：周复盘（输入确定性 digest，输出结论与下一步动作） */
  async generateWeeklyReview(digestText: string): Promise<WeeklyReviewParsed> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: weeklyReviewPrompt(digestText) },
      ],
      { temperature: 0.3, maxTokens: 1600 }
    )
    const parsed = parseWeeklyReview(raw)
    if (!parsed) throw new Error('AI 没有返回可用的复盘结果，请重试')
    return parsed
  }

  /** v5.1：AI 推荐选题（输入真实信号：热点 / 品牌 / 资料缺口 / 线索问题 / 历史高表现） */
  async generateViralTopics(input: ViralTopicsInput): Promise<ViralTopicIdea[]> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: viralTopicsPrompt(input) },
      ],
      // 思考类模型（deepseek-v4-pro / gpt-6.x）会先消耗一段 reasoning tokens，
      // 1400 的预算常常只够思考、正文为空；给到 3000，客户端还有一次自动加码重试兜底
      { temperature: 0.75, maxTokens: 3000 }
    )
    const ideas = parseViralTopics(raw)
    if (!ideas.length) throw new Error('AI 没有返回可用的选题，请重试')
    return ideas
  }

  /** v5.1：拆解我的高表现内容 → 结构与标题模板 */
  async generateViralExtract(input: ViralExtractInput): Promise<ViralExtractTemplate[]> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: viralExtractPrompt(input) },
      ],
      { temperature: 0.3, maxTokens: 1200 }
    )
    const templates = parseViralExtract(raw)
    if (!templates.length) throw new Error('AI 没有返回可用的模板，请重试')
    return templates
  }

  /** v4 M6：AI 预演回答（模拟用户向 AI 搜索提问，检查内容能否被直接引用） */
  async simulateAeo(input: AeoSimulateInput): Promise<AeoSimulateResult> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: aeoSimulatePrompt(input) },
      ],
      { temperature: 0.4, maxTokens: 1200 }
    )
    const parsed = parseAeoSimulate(raw)
    if (!parsed) throw new Error('AI 没有返回可用的预演结果，请重试')
    return parsed
  }

  /** v4 M6：AI 采信评审（light 模型，输出 5 维分与 ≤3 条问题） */
  async judgeAeo(input: AeoJudgeInput): Promise<AeoJudgeResult> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: aeoJudgePrompt(input) },
      ],
      { temperature: 0.2, maxTokens: 900 }
    )
    const parsed = parseAeoJudge(raw)
    if (!parsed) throw new Error('AI 没有返回可用的评审结果，请重试')
    return parsed
  }

  /** v4 M6：定向修订（只改问题处，输出完整正文） */
  async reviseContent(input: { title?: string; content: string; issues: Array<{ message: string; dim?: string }> }): Promise<string> {
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: aeoRevisePrompt(input) },
      ],
      { temperature: 0.3, maxTokens: 4000 }
    )
    const trimmed = raw.trim()
    const fenced = /^```(?:markdown|md)?\s*([\s\S]*?)```$/i.exec(trimmed)
    return (fenced ? fenced[1] : trimmed).trim()
  }

  /**
   * 跨平台内容适配
   * @param content Markdown 或纯文本正文
   */
  async adaptContent(
    content: string,
    sourcePlatform: string,
    targetPlatform: string,
    options: AdaptOptions = {},
    knowledge?: RetrievedContext
  ): Promise<string> {
    // 全文改写必须完整，超长文章直接拒绝，避免产出被截断的版本
    if (content.length > MAX_PROMPT_CHARS) {
      throw new Error(`文章约 ${content.length} 字，超过 AI 全文改写的上限（${MAX_PROMPT_CHARS} 字），请改用标题/摘要/标签功能`)
    }

    const hint = platformStyleHint(targetPlatform, options.platformName)
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        {
          role: 'user',
          content: withKnowledge(adaptPrompt({
            title: options.title || '',
            content: truncate(content),
            platformId: targetPlatform,
            platformName: options.platformName || targetPlatform,
            sourcePlatform: options.sourcePlatform || sourcePlatform,
          }), knowledge),
        },
      ],
      { temperature: 0.6, maxTokens: 4096 }
    )
    return stripCodeFence(raw, hint)
  }

  /**
   * 正文加工：润色 / 扩写 / 精简
   *
   * 与 adaptContent 的区别是「不换平台调性」，只做通用写作层面的加工，
   * 结果可回填为新的正文再次分发到各平台。
   */
  async rewriteContent(
    content: string,
    mode: RewriteMode = 'polish',
    options: { title?: string } = {},
    knowledge?: RetrievedContext
  ): Promise<string> {
    if (content.length > MAX_PROMPT_CHARS) {
      throw new Error(
        `文章约 ${content.length} 字，超过 AI 全文加工的上限（${MAX_PROMPT_CHARS} 字），请分段处理`
      )
    }

    const spec = REWRITE_MODES[mode] || REWRITE_MODES.polish
    const raw = await this.client.chat(
      [
        { role: 'system', content: SYSTEM_EDITOR },
        { role: 'user', content: withKnowledge(rewritePrompt({ mode, content, title: options.title }), knowledge) },
      ],
      { temperature: spec.temperature, maxTokens: 4096 }
    )

    const result = stripCodeFence(raw)
    if (!result.trim()) {
      throw new Error('AI 未返回内容，请重试或更换模型')
    }
    return result
  }
}

/**
 * 去掉模型可能加上的整篇代码块包裹
 */
function stripCodeFence(text: string, _hint?: string): string {
  const trimmed = text.trim()
  const fenced = trimmed.match(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/i)
  return fenced ? fenced[1].trim() : trimmed
}
