/**
 * 选题库与我的模板（v5.1，存 IndexedDB：topicIdeas / viralTemplates）
 */
import type { HotContext } from '../hot/types'

export type TopicSource = 'hot' | 'ai' | 'manual' | 'gap'
export type TopicStatus = 'todo' | 'writing' | 'done' | 'dropped'
export type PotentialLevel = 'high' | 'medium' | 'low'

export interface TopicIdea {
  id: string
  title: string
  /** 切入角度 */
  angle?: string
  /** 目标读者 */
  audience?: string
  /** 推荐平台（平台 id 或中文名） */
  platform?: string
  source: TopicSource
  hotContext?: HotContext
  /** 最近一次潜力自检结果（V5-2 接入，先留字段） */
  potential?: { level: PotentialLevel; score: number; at: number }
  status: TopicStatus
  /** 写作后关联的内容项目 */
  projectId?: string
  createdAt: number
  updatedAt: number
}

export interface ViralTemplate {
  id: string
  kind: 'title' | 'structure' | 'hook' | 'cta'
  name: string
  formula: string
  example?: string
  description?: string
  platforms: string[]
  source: 'builtin' | 'mine'
  /** 「拆解我的内容」来源项目 */
  fromProjectId?: string
  createdAt: number
  updatedAt: number
}
