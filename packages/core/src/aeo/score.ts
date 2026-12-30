/**
 * AI 搜索采信评分（AEO）
 *
 * M1 先固化数据结构，具体评分与修复建议在 M6 实现（core/src/aeo/score.ts）。
 * 评分维度来自 v4 方案 §7.4：答案可抽取 / 结构 / 实体一致 / 证据 / 新鲜度。
 */
export type AeoDimension = 'answerability' | 'structure' | 'entity' | 'evidence' | 'freshness'

export interface AeoIssue {
  id: string
  dim: AeoDimension
  quote?: string
  message: string
  fix?: 'rewrite' | 'add_faq' | 'add_summary' | 'unify_entity' | 'add_data'
}

export interface AeoScore {
  /** 0 - 100 */
  total: number
  dims: Record<AeoDimension, number>
  issues: AeoIssue[]
}
