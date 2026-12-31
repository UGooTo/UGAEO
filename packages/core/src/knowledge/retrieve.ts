/**
 * 知识检索：BM25 + 可选向量 → RRF 融合 → 预算裁剪 → K1..Kn
 *
 * 纯函数，不读 IDB、不调网络：扩展侧把资料切片传进来，便于单测与复用。
 * 生成内容的范例（exemplars）不混进事实块，单独放在 context.exemplars。
 */
import type {
  BrandProfile,
  KnowledgeChunk,
  KnowledgeDoc,
  RetrievalQuery,
  RetrievalResult,
  RetrievedBlock,
  RetrievedContext,
} from './types'
import { bm25Rank, cosineSimilarity, tokenize } from './bm25'
import { estimateTokens } from './hash'

export interface KnowledgeSource {
  chunk: KnowledgeChunk
  doc: Pick<KnowledgeDoc, 'id' | 'title' | 'namespace' | 'kind' | 'status' | 'sourceUrl'>
}

export interface PlaybookCandidate {
  id: string
  kind: string
  platform?: string
  status: string
  text: string
  evidence?: { score?: number }
}

export interface RetrieveInput {
  query: RetrievalQuery
  sources: KnowledgeSource[]
  brand?: BrandProfile
  playbook?: PlaybookCandidate[]
  exemplars?: Array<{ projectId: string; title: string; summary: string }>
  queryEmbedding?: number[]
}

export const RETRIEVAL_DEFAULTS = {
  topK: 6,
  tokenBudget: 1400,
  brandTokenBudget: 300,
  playbookMax: 4,
  playbookChars: 120,
  exemplarMax: 2,
  exemplarChars: 200,
  rrfK: 60,
  vectorCutoff: 0.15,
  perDocMax: 2,
}

const KIND_WEIGHT: Record<string, number> = {
  product: 1.15,
  service: 1.15,
  faq: 1.15,
  case: 1.15,
  company: 1.05,
  brand: 1.05,
  other: 1,
}

/** 把品牌档案压缩成固定事实块（始终注入，不占检索名额） */
export function compactBrandProfile(brand: BrandProfile, maxChars = 420): string {
  const parts: string[] = []
  parts.push(`品牌名：${brand.brandName || '未填写'}`)
  if (brand.oneLiner) parts.push(`一句话：${brand.oneLiner}`)
  if (brand.industry) parts.push(`行业：${brand.industry}`)
  if (brand.audience?.length) parts.push(`目标受众：${brand.audience.join('、')}`)
  if (brand.offerings?.length) {
    parts.push(
      `产品/服务：${brand.offerings
        .map(o => `${o.name}${o.desc ? `（${o.desc}）` : ''}`)
        .join('；')}`
    )
  }
  if (brand.differentiators?.length) parts.push(`差异化：${brand.differentiators.join('；')}`)
  if (brand.proofs?.length) parts.push(`证据：${brand.proofs.map(p => p.text).join('；')}`)
  if (brand.faq?.length) parts.push(`常见问题：${brand.faq.map(f => `${f.q}→${f.a}`).join('；')}`)
  if (brand.cta) parts.push(`行动引导：${brand.cta}`)
  if (brand.tabooClaims?.length) parts.push(`禁止说法：${brand.tabooClaims.join('；')}`)
  const text = parts.join('\n')
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text
}

export function retrieveKnowledge(input: RetrieveInput): RetrievalResult {
  const query = input.query
  const opts = {
    ...RETRIEVAL_DEFAULTS,
    topK: query.topK ?? RETRIEVAL_DEFAULTS.topK,
    tokenBudget: query.tokenBudget ?? RETRIEVAL_DEFAULTS.tokenBudget,
  }
  const reasons: string[] = []
  const queryText = [query.text, query.audience, query.goal, query.platform].filter(Boolean).join(' ')
  if (!queryText.trim()) {
    return {
      context: { ...(input.brand ? { brand: input.brand } : {}), blocks: [], playbook: [], exemplars: [], tokenEstimate: 0, query: '' },
      reasons: ['空查询，未检索资料'],
    }
  }

  // 只检索 brand 命名空间且 ready 的事实资料；指定 docIds 时只在这些文档里找
  const allowedDocIds = query.docIds && query.docIds.length ? new Set(query.docIds) : null
  const sources = input.sources.filter(
    s =>
      s.doc.namespace === 'brand' &&
      s.doc.status === 'ready' &&
      s.doc.kind !== 'article' &&
      s.doc.kind !== 'imagetext' &&
      (!allowedDocIds || allowedDocIds.has(s.doc.id))
  )
  const docsForBm25 = sources.map(s => ({
    id: s.chunk.id,
    text: `${s.doc.title}\n${s.chunk.headingPath.join(' ')}\n${s.chunk.text}`,
  }))
  const lexical = bm25Rank(queryText, docsForBm25)
  const lexRank = new Map(lexical.map(hit => [hit.id, hit]))

  const vectorRank = new Map<string, { similarity: number; rank: number }>()
  if (input.queryEmbedding?.length) {
    const scored: Array<{ id: string; similarity: number }> = []
    for (const s of sources) {
      if (!s.chunk.embedding?.length) continue
      const similarity = cosineSimilarity(input.queryEmbedding, s.chunk.embedding)
      if (similarity >= opts.vectorCutoff) scored.push({ id: s.chunk.id, similarity })
    }
    scored.sort((a, b) => b.similarity - a.similarity)
    scored.forEach((hit, i) => vectorRank.set(hit.id, { similarity: hit.similarity, rank: i + 1 }))
  }

  const fused: Array<{ source: KnowledgeSource; score: number; lexicalScore: number }> = []
  for (const source of sources) {
    const lex = lexRank.get(source.chunk.id)
    const vec = vectorRank.get(source.chunk.id)
    if (!lex && !vec) continue
    let score = 0
    if (lex) score += 1 / (opts.rrfK + lex.rank)
    if (vec) score += 1 / (opts.rrfK + vec.rank)
    score *= KIND_WEIGHT[source.doc.kind] || 1
    fused.push({ source, score, lexicalScore: lex?.score || 0 })
  }
  fused.sort((a, b) => b.score - a.score)
  reasons.push(`候选 ${sources.length} 块，命中 ${fused.length} 块${vectorRank.size ? '（BM25+向量 RRF）' : '（BM25）'}`)

  // 每文档最多 2 块 + 预算裁剪
  const budget = Math.max(200, opts.tokenBudget - (input.brand ? Math.min(opts.brandTokenBudget, estimateTokens(compactBrandProfile(input.brand))) : 0))
  const picked: Array<{ source: KnowledgeSource; score: number }> = []
  const perDoc = new Map<string, number>()
  let usedTokens = 0
  for (const item of fused) {
    if (picked.length >= opts.topK) break
    const count = perDoc.get(item.source.doc.id) || 0
    if (count >= opts.perDocMax) continue
    const cost = estimateTokens(item.source.chunk.text) + 16
    if (picked.length > 0 && usedTokens + cost > budget) continue
    picked.push(item)
    perDoc.set(item.source.doc.id, count + 1)
    usedTokens += cost
  }
  if (picked.length < Math.min(3, fused.length)) {
    reasons.push(`预算 ${budget} token 内命中 ${picked.length} 块`)
  }

  const blocks: RetrievedBlock[] = picked.map((item, index) => ({
    refId: `K${index + 1}`,
    chunkId: item.source.chunk.id,
    docId: item.source.doc.id,
    title: item.source.doc.title,
    kind: item.source.doc.kind,
    namespace: item.source.doc.namespace,
    text: item.source.chunk.text,
    sourceUrl: item.source.doc.sourceUrl,
  }))

  const playbook = (input.playbook || [])
    .filter(item => item.status === 'active')
    .filter(item => !item.platform || !query.platform || item.platform === query.platform)
    .sort((a, b) => (b.evidence?.score || 0) - (a.evidence?.score || 0))
    .slice(0, opts.playbookMax)
    .map(item => ({ id: item.id, kind: item.kind, text: item.text.slice(0, opts.playbookChars) }))

  const exemplars = (input.exemplars || []).slice(0, opts.exemplarMax).map(item => ({
    projectId: item.projectId,
    title: item.title,
    summary: item.summary.slice(0, opts.exemplarChars),
  }))

  const brandText = input.brand ? compactBrandProfile(input.brand) : ''
  const playbookCost = playbook.reduce((sum, p) => sum + estimateTokens(p.text) + 8, 0)
  const exemplarCost = exemplars.reduce((sum, e) => sum + estimateTokens(e.summary) + 10, 0)
  const tokenEstimate = (brandText ? Math.min(opts.brandTokenBudget, estimateTokens(brandText)) : 0) + usedTokens + playbookCost + exemplarCost

  const context: RetrievedContext = {
    ...(input.brand ? { brand: input.brand } : {}),
    blocks,
    playbook,
    exemplars,
    tokenEstimate,
    query: queryText,
  }
  return { context, reasons }
}

/** 调试：查看一段文字会被切成哪些检索词（单测用） */
export function describeTokens(text: string): string[] {
  return tokenize(text)
}
