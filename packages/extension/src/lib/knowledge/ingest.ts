/**
 * 知识库导入与索引
 *
 * - brand：用户自有资料，按内容 hash 去重；
 * - generated：已保存的内容项目自动入库（仅作为范例），内容变了才重建切片。
 */
import {
  chunkKnowledgeText,
  hashText,
  normalizeKnowledgeText,
  type BrandDocKind,
  type ContentProject,
  type KnowledgeChunk,
  type KnowledgeDoc,
} from '@ugaeo/core'
import { dbGet } from '../db/db'
import { embedDocChunks } from './embeddings'
import {
  deleteDocWithChunks,
  findBrandDocByHash,
  replaceDocWithChunks,
} from '../db/knowledge'

export interface IngestBrandInput {
  title: string
  rawText: string
  kind?: BrandDocKind
  sourceType?: KnowledgeDoc['sourceType']
  sourceUrl?: string
  tags?: string[]
}

function buildChunks(doc: KnowledgeDoc): KnowledgeChunk[] {
  const drafts = chunkKnowledgeText(doc.rawText)
  return drafts.map((draft, index) => ({
    id: `${doc.id}:${index}`,
    docId: doc.id,
    namespace: doc.namespace,
    kind: doc.kind,
    order: index,
    text: draft.text,
    headingPath: draft.headingPath,
    chars: draft.chars,
    hash: draft.hash,
  }))
}

export async function ingestBrandDoc(
  input: IngestBrandInput
): Promise<{ doc: KnowledgeDoc; chunks: number; duplicate: boolean }> {
  const raw = normalizeKnowledgeText(input.rawText)
  if (!raw) throw new Error('资料内容不能为空')
  const contentHash = hashText(raw)
  const existing = await findBrandDocByHash(contentHash)
  if (existing) return { doc: existing, chunks: 0, duplicate: true }

  const now = Date.now()
  const id = `brand:${contentHash.slice(0, 16)}`
  const doc: KnowledgeDoc = {
    id,
    namespace: 'brand',
    kind: input.kind || 'other',
    title: (input.title || raw.split('\n')[0].slice(0, 40) || '未命名资料').trim(),
    sourceType: input.sourceType || 'paste',
    sourceUrl: input.sourceUrl,
    contentHash,
    status: 'ready',
    tags: input.tags || [],
    meta: {},
    rawText: raw,
    createdAt: now,
    updatedAt: now,
  }
  const chunks = buildChunks(doc)
  await replaceDocWithChunks(doc, chunks)
  // 可选向量化：后台异步补，失败自动只用 BM25
  void embedDocChunks(doc.id).catch(() => 0)
  return { doc, chunks: chunks.length, duplicate: false }
}

/** 把内容项目同步进 generated 知识库（幂等：contentHash 未变跳过） */
export async function indexGeneratedProject(project: ContentProject): Promise<void> {
  const docId = `gen:${project.id}`
  let rawText = ''
  if (project.type === 'imagetext' && project.master.imageText) {
    const it = project.master.imageText
    rawText = [
      project.title || it.title,
      it.caption,
      ...(it.pages || []).map(p => `${p.heading}\n${p.body}`),
      it.tags?.length ? `话题：${it.tags.join(' ')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n')
  } else {
    rawText = [project.title, project.summary, project.master.markdown || project.master.html || '']
      .filter(Boolean)
      .join('\n\n')
  }
  const normalized = normalizeKnowledgeText(rawText)
  if (!normalized) {
    const existing = await dbGet<KnowledgeDoc>('knowledgeDocs', docId)
    if (existing) await deleteDocWithChunks(docId)
    return
  }
  const contentHash = hashText(normalized)
  const existing = await dbGet<KnowledgeDoc>('knowledgeDocs', docId)
  if (existing && existing.contentHash === contentHash && existing.status === 'ready') return

  const now = Date.now()
  const doc: KnowledgeDoc = {
    id: docId,
    namespace: 'generated',
    kind: project.type,
    title: project.title || '未命名内容',
    sourceType: 'generated',
    projectId: project.id,
    contentHash,
    status: 'ready',
    tags: [...(project.tags || [])],
    meta: { version: String(project.version || 1), status: project.status },
    rawText: normalized,
    createdAt: existing?.createdAt || project.createdAt || now,
    updatedAt: now,
  }
  const chunks = buildChunks(doc)
  await replaceDocWithChunks(doc, chunks)
}

export async function removeGeneratedProject(projectId: string): Promise<void> {
  await deleteDocWithChunks(`gen:${projectId}`)
}

export async function rebuildBrandDoc(docId: string): Promise<number> {
  const doc = await dbGet<KnowledgeDoc>('knowledgeDocs', docId)
  if (!doc) throw new Error('资料不存在')
  const chunks = buildChunks({ ...doc, updatedAt: Date.now() })
  await replaceDocWithChunks({ ...doc, updatedAt: Date.now() }, chunks)
  return chunks.length
}
