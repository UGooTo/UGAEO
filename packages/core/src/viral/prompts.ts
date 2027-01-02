/**
 * 选题推荐 / 我的模板 的提示词（v5.1）
 */
import type { ViralExtractInput, ViralTopicsInput } from './types'

const PLATFORM_NAMES = 'zhihu（知乎）/ xiaohongshu（小红书）/ wechat（公众号）/ toutiao（头条）'

export function viralTopicsPrompt(input: ViralTopicsInput): string {
  const section = (title: string, lines: string[]) =>
    lines.length ? `${title}\n${lines.map(line => `- ${line}`).join('\n')}\n` : ''
  return `你是内容选题策划。基于下面这些真实信号，提出 5 个具体、可写、有明确读者的选题。

${section('【当前热点】', input.hotTitles.slice(0, 12))}${section('【用户指定的选题方向 / 关键词】', input.topicSeed ? [input.topicSeed] : [])}${section('【品牌】', input.brand ? [input.brand] : [])}${section('【知识库资料缺口（客户问了但资料没覆盖）】', (input.gaps || []).slice(0, 6))}${section('【线索里反复出现的问题】', (input.leadQuestions || []).slice(0, 6))}${section('【历史高表现内容主题】', (input.highPerformers || []).slice(0, 6))}
【要求】
1. 每条包含：title（≤30 字，具体，可用数字 / 反例 / 结果承诺）、angle（切入角度，≤60 字）、audience（目标读者，≤20 字）、platform（从 ${PLATFORM_NAMES} 中选一个，填英文 id）、reason（为什么值得写，≤60 字，点明用了上面哪条信号）。
2. 禁止编造数据、机构、人名；不要用「震惊 / 必看 / 速看」这类标题党词。
3. 5 条之间角度互不重复；优先用「资料缺口 / 线索问题 / 历史高表现」信号，热点只做借势。
4. 没有某类信号时忽略它，不要硬凑。

只输出 JSON，不要解释、不要代码块标记：
{"ideas":[{"title":"标题","angle":"切入角度","audience":"目标读者","platform":"zhihu","reason":"理由"}]}`
}

export function viralExtractPrompt(input: ViralExtractInput): string {
  const metrics = [
    input.platform ? `平台 ${input.platform}` : '',
    typeof input.views === 'number' ? `阅读 ${input.views}` : '',
    typeof input.likes === 'number' ? `点赞 ${input.likes}` : '',
    typeof input.leads === 'number' ? `线索 ${input.leads}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return `你是内容结构分析师。请拆解下面这篇在本账号表现较好的文章，提炼 2 条可以复用的写作模板。

【标题】${input.title}
${metrics ? `【数据】${metrics}\n` : ''}【正文】（最多 6000 字）
${input.markdown.slice(0, 6000)}

【输出要求】只输出 JSON，包含 templates 数组，恰好 2 条：
1. kind = "structure"：结构骨架（如 总-分-总 / 清单体 / 教程体 / 观点体 / 故事体）。formula 写清每一段该写什么，用 {占位} 表示可替换内容，例如「开头用 {痛点场景} 引入 → 3 个要点：{结论}+{解释}+{例子} → 结尾 {行动引导}」；example 用本文对应内容示范（≤60 字）；description ≤50 字。
2. kind = "title"：标题公式，保留本文句式、用 {占位} 替换具体词；example 用本文标题示范；description ≤50 字。
两条模板的 name 各 ≤12 字；不要编造本文没有的数据或结构。

JSON 形状：
{"templates":[{"kind":"structure","name":"","formula":"","example":"","description":""},{"kind":"title","name":"","formula":"","example":"","description":""}]}`
}
