/**
 * 知识库向量化（可选增强）
 *
 * 走后台 AI_EMBED → 官方 /v1/embeddings；网关不支持或未配 Key 时返回 null，
 * 检索自动退回 BM25，不影响任何主流程。只给品牌事实资料建向量（生成内容范例不建，省成本）。
 */
import { dbGetAll, dbPutMany } from '../db/db'
import type { KnowledgeChunk } from '@ugaeo/core'

export const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small'
const BATCH_SIZE = 16
const MAX_CHUNKS = 64

export async function embedTexts(texts: string[], model?: string): Promise<number[][] | null> {
  if (!texts.length) return []
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'AI_EMBED',
      payload: { texts, model },
    })
    if (!response?.ok || !Array.isArray(response.data)) return null
    return response.data as number[][]
  } catch {
    return null
  }
}

export async function embedQuery(text: string): Promise<number[] | undefined> {
  const vectors = await embedTexts([text.slice(0, 2000)])
  return vectors?.[0]
}

/** 为指定文档的切片补齐向量（已有向量的跳过） */
export async function embedDocChunks(docId: string): Promise<number> {
  try {
    const all = await dbGetAll<KnowledgeChunk>('knowledgeChunks')
    const pending = all
      .filter(c => c.docId === docId && !c.embedding?.length)
      .slice(0, MAX_CHUNKS)
    if (!pending.length) return 0
    let updated = 0
    for (let i = 0; i < pending.length; i += BATCH_SIZE) {
      const batch = pending.slice(i, i + BATCH_SIZE)
      const vectors = await embedTexts(batch.map(c => `${c.headingPath.join(' ')}\n${c.text}`.slice(0, 2000)))
      if (!vectors) break
      const changed = batch.map((chunk, index) => ({
        ...chunk,
        embedding: vectors[index],
        embeddingModel: DEFAULT_EMBEDDING_MODEL,
      }))
      await dbPutMany('knowledgeChunks', changed)
      updated += changed.length
    }
    return updated
  } catch {
    return 0
  }
}
