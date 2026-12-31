/**
 * 潜力自检 / 写作模板的规则常量（v5.2）
 *
 * 全部是「词表 + 正则 + 平台画像」的确定性规则，零 AI 调用、零算力：
 * 同一份输入在任何时候都得到同一个分数，用户改一个词就能看到变化。
 * UI（写作表单、工作台、标题候选）与后台提示词共用这里的平台画像。
 */
import type { ViralTemplate } from '../topics/types'

export const TEMPLATE_KIND_LABEL: Record<ViralTemplate['kind'], string> = {
  title: '标题公式',
  structure: '结构骨架',
  hook: '开头钩子',
  cta: '结尾引导',
}

export interface ViralPlatformProfile {
  id: string
  name: string
  /** 标题篇幅舒适区（字数，含两端） */
  titleRange: [number, number]
  /** 该平台偏好的标题 / 选题词 */
  prefer: RegExp
  /** 给 AI 的一句话平台调性说明 */
  hint: string
}

/**
 * 内容平台的写作画像（与发布平台 id 对齐：微信公众号是 weixin，不是 wechat）
 * 没有列出的平台按通用标准评估。
 */
export const VIRAL_PLATFORM_PROFILES: Record<string, ViralPlatformProfile> = {
  zhihu: {
    id: 'zhihu',
    name: '知乎',
    titleRange: [16, 32],
    prefer: /如何|为什么|怎么|案例|复盘|方法|实测|对比|深度|原理|清单|避坑|经验|评测|指南/,
    hint: '问题-答案结构，开头直接给结论，再用案例与证据展开；标题可以用「如何 / 为什么」',
  },
  weixin: {
    id: 'weixin',
    name: '微信公众号',
    titleRange: [14, 30],
    prefer: /案例|复盘|方法|清单|避坑|真相|规律|为什么|怎么办|故事|拆解|总结|经验/,
    hint: '叙事完整、段落短（2~3 行一段），标题克制、少用感叹号',
  },
  toutiao: {
    id: 'toutiao',
    name: '头条号',
    titleRange: [18, 30],
    prefer: /最新|揭秘|曝光|原因|为何|怎么|看看|重磅|刚刚|盘点|内幕|真相/,
    hint: '信息密度高，结论前置，标题直白，少用抽象概念',
  },
  xiaohongshu: {
    id: 'xiaohongshu',
    name: '小红书',
    titleRange: [12, 24],
    prefer: /亲测|攻略|避坑|教程|测评|清单|分享|合集|新手|平价|真实|踩坑|好物/,
    hint: '口语化、短句，第一人称经验更能打动人；标题可用数字 + 结果，少用书面语',
  },
  baijiahao: {
    id: 'baijiahao',
    name: '百家号',
    titleRange: [16, 30],
    prefer: /最新|盘点|解读|分析|为什么|如何|全面|揭秘/,
    hint: '资讯与解读向，先给事实再给观点，署名与信息源要清楚',
  },
  juejin: {
    id: 'juejin',
    name: '掘金',
    titleRange: [14, 36],
    prefer: /实战|踩坑|原理|源码|性能|架构|入门|手写|从0到1|避坑|总结/,
    hint: '技术实战：先讲问题与结果，再给步骤、代码或配置，少讲空话',
  },
  csdn: {
    id: 'csdn',
    name: 'CSDN',
    titleRange: [14, 36],
    prefer: /教程|实战|详解|避坑|原理|源码|入门|最佳实践|问题|解决/,
    hint: '技术教程：步骤可复现，代码可运行，标题直接点明技术点',
  },
  weibo: {
    id: 'weibo',
    name: '微博',
    titleRange: [8, 24],
    prefer: /[?？#]|刚刚|最新|热议|回应|实锤|怎么看/,
    hint: '短平快，观点明确，一到两个话题点；正文可用短段落与话题标签',
  },
  bilibili: {
    id: 'bilibili',
    name: '哔哩哔哩',
    titleRange: [14, 32],
    prefer: /教程|测评|实测|开箱|攻略|避坑|入门|保姆级|挑战/,
    hint: '专栏 / 视频文案：开头抛问题，过程有步骤，结尾有总结与行动引导',
  },
}

/** 写作表单「目标平台」下拉里的平台（顺序即展示顺序） */
export const WRITE_TARGET_PLATFORM_IDS = [
  'zhihu',
  'weixin',
  'toutiao',
  'xiaohongshu',
  'baijiahao',
  'juejin',
  'csdn',
  'weibo',
  'bilibili',
] as const

export const WRITE_PLATFORMS: Array<{ id: string; name: string }> = WRITE_TARGET_PLATFORM_IDS.map(id => ({
  id,
  name: VIRAL_PLATFORM_PROFILES[id].name,
}))

export function platformDisplayName(id?: string): string {
  if (!id) return ''
  return VIRAL_PLATFORM_PROFILES[id]?.name || id
}

/** 标题党 / 夸大词：出现即扣分并提示，平台也会降权 */
export const CLICKBAIT_WORDS = [
  '震惊',
  '必看',
  '速看',
  '紧急',
  '惊呆',
  '不可思议',
  '颠覆',
  '炸裂',
  '吓人',
  '疯传',
  '全网都在',
  '不看后悔',
  '史上最',
  '速来',
]

/** 结尾行动引导词（CTA） */
export const CTA_PATTERN = /评论|留言|私信|关注|收藏|转发|领取|联系|扫码|咨询|告诉我|扣1|报名/

/** 案例 / 数据 / 实操信号词 */
export const EVIDENCE_PATTERN = /案例|例子|比如|实测|数据|结果|第一步|亲测|复盘|对比|表格|清单/

/** FAQ 信号 */
export const FAQ_PATTERN = /常见问题|FAQ|问答|Q&A|Q：|问：|答疑/

/** 文章篇幅选项（写作表单「篇幅」三档） */
export const ARTICLE_LENGTH_OPTIONS = [
  { id: 'short', label: '短', range: [800, 1200] as [number, number] },
  { id: 'medium', label: '中', range: [1500, 2200] as [number, number] },
  { id: 'long', label: '长', range: [2500, 3500] as [number, number] },
]

export type ArticleLengthId = (typeof ARTICLE_LENGTH_OPTIONS)[number]['id']
