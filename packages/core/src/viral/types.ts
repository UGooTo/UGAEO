/**
 * 选题推荐 / 内容拆解的输出类型与解析（v5.1）
 */
export interface ViralTopicIdea {
  title: string
  angle: string
  audience?: string
  platform?: string
  reason?: string
}

export interface ViralExtractTemplate {
  kind: 'structure' | 'title'
  name: string
  formula: string
  example?: string
  description?: string
}

export interface ViralTopicsInput {
  /** 当前热点标题（Top 10 左右） */
  hotTitles: string[]
  /** 用户在选题库里填的方向 / 关键词（可空） */
  topicSeed?: string
  /** 品牌一句话（品牌名：一句话说明） */
  brand?: string
  /** 知识库资料缺口（客户问了但资料没覆盖的问题） */
  gaps?: string[]
  /** 线索里反复出现的问题 */
  leadQuestions?: string[]
  /** 历史高表现内容主题 */
  highPerformers?: string[]
}

export interface ViralExtractInput {
  title: string
  markdown: string
  views?: number
  likes?: number
  leads?: number
  platform?: string
}
