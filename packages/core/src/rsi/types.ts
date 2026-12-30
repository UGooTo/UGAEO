/**
 * RSI（受控递归自我改进）数据模型（M6）
 * 字段按 docs/产品迭代开发方案-v4-终极执行版.md §3.3 实现。
 */
export type PlaybookKind = 'platform' | 'topic' | 'expression' | 'pitfall' | 'audience' | 'experiment'

export interface PlaybookItem {
  id: string
  kind: PlaybookKind
  platform?: string
  text: string
  status: 'candidate' | 'active' | 'retired'
  version: number
  evidence: { uses: number; wins: number; score: number; sampleSize: number }
  createdAt: number
  updatedAt: number
}

export interface PolicyVersion {
  id: string
  scope: 'global' | 'platform' | 'task'
  target?: string
  status: 'candidate' | 'active' | 'retired'
  /** 注入提示词的策略片段（≤120 字/条） */
  rules: string[]
  source: 'review' | 'manual' | 'eval'
  evidence: { sampleSize: number; baselineScore: number; candidateScore: number; note?: string }
  createdAt: number
  promotedAt?: number
}

export interface PreferenceSample {
  id: string
  taskType: string
  projectId?: string
  original: string
  final: string
  accepted: boolean
  createdAt: number
}

export interface Experiment {
  id: string
  projectId: string
  type: 'title' | 'hook' | 'structure'
  variants: Array<{ id: string; label: string; content: string; platform?: string }>
  status: 'running' | 'done' | 'abandoned'
  createdAt: number
  endedAt?: number
}
