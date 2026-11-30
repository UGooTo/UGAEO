/**
 * 复盘提示词
 *
 * 目标不是让模型夸一遍数据，而是产出「下一轮怎么做」的具体改动：
 * 选题、平台配比、标题角度、CTA 位置。所以要求里写死了必须给可执行项，
 * 并要求模型在数据不足时说明不足，而不是编数字。
 */

import { formatCompact, rate, type ChannelStat, type ContentStat, type Kpi, type PlatformStat } from './aggregate'

export interface ReviewPromptInput {
  kpi: Kpi
  platforms: PlatformStat[]
  contents: ContentStat[]
  channels: ChannelStat[]
  /** 统计窗口天数 */
  days: number
}

const CHANNEL_LABEL: Record<string, string> = {
  comment: '评论',
  dm: '私信',
  form: '表单',
  phone: '电话',
  wechat: '微信',
  other: '其他',
}

export function buildReviewPrompt(input: ReviewPromptInput): string {
  const { kpi, platforms, contents, channels, days } = input

  const platformLines = platforms
    .slice(0, 12)
    .map(p => `- ${p.platform}：内容 ${p.contents} 篇，阅读 ${p.views}，互动 ${p.interactions}，询盘 ${p.inquiries}`)
    .join('\n')

  const topLines = contents
    .slice(0, 5)
    .map((c, i) => `${i + 1}. ${c.title}（阅读 ${c.views}，互动 ${c.interactions}，询盘 ${c.inquiries}）`)
    .join('\n')

  const channelLines =
    channels.map(c => `${CHANNEL_LABEL[c.channel] || c.channel} ${c.count} 条`).join('，') || '暂无'

  return `你是内容增长顾问。下面是最近 ${days} 天的分发效果数据，请做一次复盘并给出下一轮的具体动作。

## 总体
- 内容 ${kpi.contents} 篇，分发成功 ${kpi.published} 次（草稿 ${kpi.draft} 次不计效果）
- 阅读 ${kpi.views}，互动 ${kpi.interactions}，互动率 ${rate(kpi.interactions, kpi.views).toFixed(1)}%
- 询盘 ${kpi.inquiries} 条，成交 ${kpi.won} 条，成交金额 ${formatCompact(kpi.revenue)}
- 阅读最高的平台：${kpi.bestPlatform || '暂无数据'}

## 分平台
${platformLines || '- 暂无'}

## 表现最好的内容
${topLines || '暂无'}

## 询盘来源渠道
${channelLines}

## 输出要求
1. **结论（3 条以内）**：哪类选题、哪个平台值得加投，哪类应该减。必须引用上面的具体数字。
2. **问题**：指出数据里最可疑的一处（例如某平台分发多但零互动、询盘全来自人工登记等）。
3. **下一轮动作（5 条以内）**：每条要能直接执行，写清「写什么选题 + 发哪些平台 + 改哪个细节（标题角度 / CTA 位置 / 发布时段）」。
4. 数据不足以支撑结论时，直接说明「样本不足」，不要编造趋势。

用 Markdown 输出，最后单独一节「## 下一轮选题」，每行一条，格式为 \`- 选题：<一句话>\`。`
}

/** 从模型输出里抽出「## 下一轮选题」下的条目 */
export function parseNextActions(markdown: string): string[] {
  const section = markdown.split(/^##\s*下一轮选题\s*$/m)[1]
  if (!section) return []
  return section
    .split('\n')
    .map(line => line.trim())
    .filter(line => /^[-*]\s+/.test(line))
    .map(line => line.replace(/^[-*]\s+/, '').replace(/^选题[:：]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 8)
}
