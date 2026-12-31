/**
 * 本地知识库数据模型（v4）
 *
 * brand：用户自有原始资料（企业 / 品牌 / 产品 / 服务 / 案例 / FAQ）；
 * generated：保存/发布过的内容资产，仅作为范例检索，不作为事实来源。
 */
import type { ContentGoal, ContentType } from '../content/types'

export type KnowledgeNamespace = 'brand' | 'generated'

export type BrandDocKind = 'company' | 'brand' | 'product' | 'service' | 'case' | 'faq' | 'other'
export type GeneratedKind = 'article' | 'imagetext'
export type KnowledgeKind = BrandDocKind | GeneratedKind

export interface BrandProfile {
  brandName: string
  oneLiner: string
  industry?: string
  audience: string[]
  offerings: Array<{ name: string; desc: string; priceRange?: string; url?: string }>
  differentiators: string[]
  proofs: Array<{ text: string; sourceChunkId?: string }>
  faq: Array<{ q: string; a: string }>
  cta: string
  tabooClaims: string[]
  updatedAt: number
}

export interface KnowledgeDoc {
  id: string
  namespace: KnowledgeNamespace
  kind: KnowledgeKind
  title: string
  sourceType: 'paste' | 'file' | 'url' | 'feishu' | 'generated'
  sourceUrl?: string
  projectId?: string
  contentHash: string
  status: 'indexing' | 'ready' | 'failed' | 'disabled'
  tags: string[]
  meta: Record<string, string>
  rawText: string
  createdAt: number
  updatedAt: number
  error?: string
}

export interface KnowledgeChunk {
  id: string
  docId: string
  namespace: KnowledgeNamespace
  kind: KnowledgeKind
  order: number
  text: string
  headingPath: string[]
  chars: number
  hash: string
  /** 可选：官方 /v1/embeddings 向量（无向量时只用 BM25） */
  embedding?: number[]
  embeddingModel?: string
}

export interface RetrievedBlock {
  /** 当次检索的编号 K1..Kn */
  refId: string
  chunkId: string
  docId: string
  title: string
  kind: KnowledgeKind
  namespace: KnowledgeNamespace
  text: string
  sourceUrl?: string
}

export interface RetrievedContext {
  brand?: BrandProfile
  blocks: RetrievedBlock[]
  playbook: Array<{ id: string; kind: string; text: string }>
  exemplars: Array<{ projectId: string; title: string; summary: string }>
  tokenEstimate: number
  query: string
}

/** 用户对「这次生成引用哪些知识」的选择（v5.1） */
export interface KnowledgeScope {
  mode: 'all' | 'none' | 'selected'
  /** mode = selected 时生效：只检索这些文档 */
  docIds?: string[]
  /** 是否同时注入品牌档案（默认 true） */
  includeProfile?: boolean
}

export interface RetrievalQuery {
  text: string
  type?: ContentType
  goal?: ContentGoal
  audience?: string
  platform?: string
  topK?: number
  tokenBudget?: number
  includeGenerated?: boolean
  /** 只在这些文档里检索（空 / 缺省 = 全部 brand 资料） */
  docIds?: string[]
  /** 是否注入品牌档案（默认 true） */
  includeProfile?: boolean
}

export interface RetrievalResult {
  context: RetrievedContext
  /** 便于调试的检索过程说明（不含全文日志） */
  reasons: string[]
}
