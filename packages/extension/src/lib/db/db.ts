/**
 * IndexedDB 封装（数据库 ugaeo-db，version 1）
 *
 * 大体积数据（内容项目、知识库、发布任务、指标、线索、算力账本等）全部放这里，
 * chrome.storage.local 只保留小体积设置。所有对象仓库与索引按 v4 方案 §3.2 一次建好，
 * 后续里程碑只增数据不改结构；改结构必须升 DB_VERSION 并写升级分支。
 */
export const DB_NAME = 'ugaeo-db'
export const DB_VERSION = 2

export const STORE_NAMES = [
  'projects',
  'publishJobs',
  'metricSnapshots',
  'touches',
  'leads',
  'reviews',
  'knowledgeDocs',
  'knowledgeChunks',
  'brandProfiles',
  'playbookItems',
  'policyVersions',
  'experiments',
  'preferenceSamples',
  'evalCases',
  'usageLedger',
  'platformPresets',
  'platformPrefs',
  'backups',
  // v5.1：找选题（选题库 / 热榜缓存 / 我的模板）
  'topicIdeas',
  'hotSnapshots',
  'viralTemplates',
] as const

export type StoreName = (typeof STORE_NAMES)[number]

interface StoreSchema {
  name: StoreName
  indexes: Array<[name: string, keyPath: string | string[]]>
}

export const STORE_SCHEMAS: StoreSchema[] = [
  { name: 'projects', indexes: [['parentId', 'parentId'], ['status', 'status'], ['type', 'type'], ['updatedAt', 'updatedAt']] },
  { name: 'publishJobs', indexes: [['projectId', 'projectId'], ['syncId', 'syncId'], ['status', 'status'], ['queuedAt', 'queuedAt']] },
  { name: 'metricSnapshots', indexes: [['projectId', 'projectId'], ['platform', 'platform'], ['at', 'at'], ['source', 'source']] },
  { name: 'touches', indexes: [['projectId', 'projectId'], ['code', 'code'], ['at', 'at']] },
  { name: 'leads', indexes: [['projectId', 'projectId'], ['stage', 'stage'], ['platform', 'platform'], ['createdAt', 'createdAt'], ['dedupeHash', 'dedupeHash']] },
  { name: 'reviews', indexes: [['createdAt', 'createdAt'], ['periodEnd', 'periodEnd']] },
  { name: 'knowledgeDocs', indexes: [['namespace', 'namespace'], ['kind', 'kind'], ['status', 'status'], ['updatedAt', 'updatedAt'], ['contentHash', 'contentHash'], ['projectId', 'projectId']] },
  { name: 'knowledgeChunks', indexes: [['docId', 'docId'], ['namespace', 'namespace'], ['kind', 'kind']] },
  { name: 'brandProfiles', indexes: [] },
  { name: 'playbookItems', indexes: [['kind', 'kind'], ['status', 'status'], ['platform', 'platform'], ['updatedAt', 'updatedAt']] },
  { name: 'policyVersions', indexes: [['status', 'status'], ['createdAt', 'createdAt']] },
  { name: 'experiments', indexes: [['projectId', 'projectId'], ['status', 'status']] },
  { name: 'preferenceSamples', indexes: [['createdAt', 'createdAt'], ['taskType', 'taskType']] },
  { name: 'evalCases', indexes: [['kind', 'kind'], ['createdAt', 'createdAt']] },
  { name: 'usageLedger', indexes: [['createdAt', 'createdAt'], ['projectId', 'projectId'], ['taskType', 'taskType']] },
  { name: 'platformPresets', indexes: [['order', 'order'], ['builtin', 'builtin']] },
  { name: 'platformPrefs', indexes: [] },
  { name: 'backups', indexes: [['createdAt', 'createdAt']] },
  { name: 'topicIdeas', indexes: [['status', 'status'], ['platform', 'platform'], ['updatedAt', 'updatedAt']] },
  { name: 'hotSnapshots', indexes: [['fetchedAt', 'fetchedAt']] },
  { name: 'viralTemplates', indexes: [['kind', 'kind'], ['updatedAt', 'updatedAt']] },
]

let dbPromise: Promise<IDBDatabase> | null = null

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const factory = globalThis.indexedDB
    if (!factory) {
      reject(new Error('当前环境不支持 IndexedDB'))
      return
    }
    const request = factory.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const schema of STORE_SCHEMAS) {
        const store = db.objectStoreNames.contains(schema.name)
          ? request.transaction!.objectStore(schema.name)
          : db.createObjectStore(schema.name, { keyPath: 'id' })
        for (const [name, keyPath] of schema.indexes) {
          if (!store.indexNames.contains(name)) {
            store.createIndex(name, keyPath, { unique: false })
          }
        }
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('打开本地数据库失败'))
    request.onblocked = () => reject(new Error('本地数据库被其它标签页占用，请关闭旧控制台后重试'))
  })
  return dbPromise
}

/** 仅测试用：清掉缓存的连接并删除数据库 */
export async function deleteDbForTests(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise.catch(() => null)
    db?.close()
  }
  dbPromise = null
  await new Promise<void>(resolve => {
    const request = globalThis.indexedDB?.deleteDatabase(DB_NAME)
    if (!request) return resolve()
    request.onsuccess = () => resolve()
    request.onerror = () => resolve()
    request.onblocked = () => resolve()
  })
}

export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('IndexedDB 请求失败'))
  })
}

export function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('IndexedDB 事务失败'))
    tx.onabort = () => reject(tx.error || new Error('IndexedDB 事务被中止'))
  })
}

/** 单次读写小助手：自动等待事务完成，不把事务逃逸出去 */
export async function dbGet<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb()
  const tx = db.transaction(store, 'readonly')
  const result = await requestToPromise<T | undefined>(tx.objectStore(store).get(key))
  return result
}

export async function dbGetAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb()
  const tx = db.transaction(store, 'readonly')
  return requestToPromise<T[]>(tx.objectStore(store).getAll())
}

export async function dbPut<T>(store: StoreName, value: T): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).put(value)
  await txDone(tx)
}

export async function dbPutMany<T>(store: StoreName, values: T[]): Promise<void> {
  if (values.length === 0) return
  const db = await openDb()
  const tx = db.transaction(store, 'readwrite')
  const objectStore = tx.objectStore(store)
  for (const value of values) objectStore.put(value)
  await txDone(tx)
}

export async function dbDelete(store: StoreName, key: IDBValidKey): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).delete(key)
  await txDone(tx)
}

export async function dbClear(store: StoreName): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).clear()
  await txDone(tx)
}

/** 写操作串行队列：避免多个读-改-写并发互相覆盖 */
let writeQueue: Promise<unknown> = Promise.resolve()
export function serialWrite<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(fn, fn)
  writeQueue = run.catch(() => undefined)
  return run
}
