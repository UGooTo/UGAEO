/**
 * 知识库仓库（IndexedDB knowledgeDocs / knowledgeChunks / brandProfiles）
 */
import type { BrandProfile, KnowledgeChunk, KnowledgeDoc } from '@ugaeo/core'
import { dbDelete, dbGet, dbGetAll, dbPut } from './db'
import { openDb, txDone } from './db'

export async function listKnowledgeDocs(): Promise<KnowledgeDoc[]> {
  const all = await dbGetAll<KnowledgeDoc>('knowledgeDocs')
  return all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
}

export async function getKnowledgeDoc(id: string): Promise<KnowledgeDoc | null> {
  return (await dbGet<KnowledgeDoc>('knowledgeDocs', id)) || null
}

export async function findBrandDocByHash(hash: string): Promise<KnowledgeDoc | null> {
  const all = await listKnowledgeDocs()
  return all.find(d => d.namespace === 'brand' && d.contentHash === hash) || null
}

export async function getKnowledgeChunks(docId: string): Promise<KnowledgeChunk[]> {
  const all = await dbGetAll<KnowledgeChunk>('knowledgeChunks')
  return all.filter(c => c.docId === docId).sort((a, b) => a.order - b.order)
}

/** 原子替换一篇文档及其全部切片 */
export async function replaceDocWithChunks(doc: KnowledgeDoc, chunks: KnowledgeChunk[]): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['knowledgeDocs', 'knowledgeChunks'], 'readwrite')
  const chunkStore = tx.objectStore('knowledgeChunks')
  // 删掉旧切片（通过游标按 docId 索引删，避免先读后写跨事务）
  await new Promise<void>((resolve, reject) => {
    const req = chunkStore.index('docId').openCursor(IDBKeyRange.only(doc.id))
    req.onsuccess = () => {
      const cursor = req.result
      if (cursor) {
        cursor.delete()
        cursor.continue()
      } else {
        resolve()
      }
    }
    req.onerror = () => reject(req.error)
  })
  tx.objectStore('knowledgeDocs').put(doc)
  for (const chunk of chunks) chunkStore.put(chunk)
  await txDone(tx)
}

export async function deleteDocWithChunks(docId: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['knowledgeDocs', 'knowledgeChunks'], 'readwrite')
  tx.objectStore('knowledgeDocs').delete(docId)
  const chunkStore = tx.objectStore('knowledgeChunks')
  await new Promise<void>((resolve, reject) => {
    const req = chunkStore.index('docId').openCursor(IDBKeyRange.only(docId))
    req.onsuccess = () => {
      const cursor = req.result
      if (cursor) {
        cursor.delete()
        cursor.continue()
      } else resolve()
    }
    req.onerror = () => reject(req.error)
  })
  await txDone(tx)
}

export async function listBrandSources(): Promise<Array<{ chunk: KnowledgeChunk; doc: KnowledgeDoc }>> {
  const [docs, chunks] = await Promise.all([
    dbGetAll<KnowledgeDoc>('knowledgeDocs'),
    dbGetAll<KnowledgeChunk>('knowledgeChunks'),
  ])
  const docMap = new Map(docs.filter(d => d.namespace === 'brand' && d.status === 'ready').map(d => [d.id, d]))
  const out: Array<{ chunk: KnowledgeChunk; doc: KnowledgeDoc }> = []
  for (const chunk of chunks) {
    const doc = docMap.get(chunk.docId)
    if (doc) out.push({ chunk, doc })
  }
  return out
}

export async function listGeneratedDocs(): Promise<KnowledgeDoc[]> {
  const all = await dbGetAll<KnowledgeDoc>('knowledgeDocs')
  return all.filter(d => d.namespace === 'generated' && d.status === 'ready')
}

export async function getBrandProfile(): Promise<BrandProfile | null> {
  return (await dbGet<BrandProfile>('brandProfiles', 'main')) || null
}

export async function saveBrandProfile(profile: BrandProfile): Promise<void> {
  await dbPut('brandProfiles', { ...profile, id: 'main', updatedAt: Date.now() } as BrandProfile & { id: string })
}

export async function deleteKnowledgeDoc(docId: string): Promise<void> {
  await deleteDocWithChunks(docId)
}

export async function deleteBrandDocByProject(projectId: string): Promise<void> {
  // 仅用于清理生成内容对应的索引（命名空间不同，这里只是删除 doc+chunks）
  await deleteDocWithChunks(`gen:${projectId}`)
}

export function removeRawDbKeys(): void {
  // 保留占位以兼容后续清理逻辑；具体删除走 deleteDocWithChunks
  void dbDelete
}
