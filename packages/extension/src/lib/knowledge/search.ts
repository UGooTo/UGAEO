/**
 * 知识检索桥接：从 IndexedDB 读资料，调用 core 纯函数检索
 */
import {
  bm25Rank,
  retrieveKnowledge,
  type RetrievalQuery,
  type RetrievalResult,
  type RetrievedContext,
} from '@ugaeo/core'
import type { ContentProject } from '@ugaeo/core'
import {
  getBrandProfile,
  listBrandSources,
  listGeneratedDocs,
} from '../db/knowledge'
import { dbGetAll } from '../db/db'
import { embedQuery } from './embeddings'

export async function retrieveForQuery(query: RetrievalQuery): Promise<RetrievalResult> {
  const [sources, brand, docs, playbooks] = await Promise.all([
    listBrandSources(),
    getBrandProfile(),
    listGeneratedDocs(),
    dbGetAll<Record<string, unknown>>('playbookItems'),
  ])

  // 范例：按主题从生成内容里挑 1~2 篇（只取标题+摘要，不注入全文）
  let exemplars: Array<{ projectId: string; title: string; summary: string }> = []
  if (query.includeGenerated !== false && docs.length) {
    const candidates = docs.filter(d => !query.type || d.kind === query.type)
    const hits = bm25Rank(
      query.text,
      candidates.map(d => ({ id: d.id, text: `${d.title}\n${d.rawText}` }))
    )
    const projects = await dbGetAll<ContentProject>('projects')
    const projectMap = new Map(projects.map(p => [`gen:${p.id}`, p]))
    exemplars = hits
      .map(hit => {
        const doc = docs.find(d => d.id === hit.id)
        const project = doc?.projectId ? projectMap.get(doc.id) : undefined
        if (!doc || !project) return null
        return { projectId: project.id, title: project.title || doc.title, summary: doc.rawText.slice(0, 200) }
      })
      .filter((x): x is { projectId: string; title: string; summary: string } => x !== null)
      .slice(0, 2)
  }

  const playbook = (playbooks as Array<{ id?: string; kind?: string; platform?: string; status?: string; text?: string; evidence?: { score?: number } }>)
    .filter(p => typeof p.id === 'string' && typeof p.text === 'string' && p.status === 'active')
    .map(p => ({
      id: p.id as string,
      kind: String(p.kind || 'expression'),
      platform: p.platform,
      status: 'active',
      text: p.text as string,
      evidence: p.evidence,
    }))

  // 只有资料库里存在向量时才请求查询向量（没有则零成本走 BM25）
  let queryEmbedding: number[] | undefined
  if (sources.some(item => item.chunk.embedding?.length)) {
    queryEmbedding = await embedQuery(query.text)
  }

  return retrieveKnowledge({
    query,
    sources,
    brand: brand || undefined,
    playbook,
    exemplars,
    ...(queryEmbedding ? { queryEmbedding } : {}),
  })
}

/** 任务文本 → 检索查询：统一入口，避免各任务自己拼题 */
export function queryFromText(text: string, extra: Partial<RetrievalQuery> = {}): RetrievalQuery {
  return { text: text.slice(0, 1200), ...extra }
}

export function emptyContext(query = ''): RetrievedContext {
  return { blocks: [], playbook: [], exemplars: [], tokenEstimate: 0, query }
}
