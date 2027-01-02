/**
 * 原地升级（unpacked 安装）
 *
 * 背景：Chrome 扩展不能自己改自己的文件（应用商店 / crx 由浏览器负责更新）。
 * 但我们分发的是「解压 zip → 加载已解压的扩展程序」：
 * 1. 用户在「设置 → 版本更新」里授权一次扩展安装目录（File System Access API）；
 * 2. 以后点一次「一键更新」：从 GitHub Release 下载 zip → 校验版本与扩展 key →
 *    覆盖写入同一个目录 → `chrome.runtime.reload()` 自动重载；
 * 3. 扩展 ID 由 manifest.key 固定、目录不变，chrome.storage.local / IndexedDB
 *    里的内容、草稿、密钥保险箱等历史数据全部保留。
 *
 * 安全约束：
 * - 只允许写入「manifest.key 与当前扩展一致」的目录，防止授权错文件夹；
 * - zip 内路径禁止 .. / 绝对路径；manifest 版本必须与 Release 标注一致；
 * - 先完整下载 + 解压 + 校验，再开始覆盖写入，尽量把中途失败概率压到最低。
 */
import JSZip from 'jszip'
import { normalizeVersion } from '@ugaeo/core'

export interface WritableLike {
  write(data: Blob | Uint8Array | string): Promise<void>
  close(): Promise<void>
}

export interface FileHandleLike {
  getFile(): Promise<File>
  createWritable(options?: { keepExistingData?: boolean }): Promise<WritableLike>
}

export interface DirHandleLike {
  name: string
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirHandleLike>
  queryPermission?(descriptor?: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(descriptor?: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
}

type PickerWindow = Window & {
  showDirectoryPicker?: (options?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<DirHandleLike>
}

export interface UpdateProgress {
  phase: 'download' | 'unzip' | 'verify' | 'write' | 'done'
  message: string
  loaded?: number
  total?: number
}

export interface ExtensionDirInfo {
  name: string
  version: string
}

export interface PackageEntry {
  path: string
  data: Uint8Array
}

const DB_NAME = 'ugaeo-updater'
const STORE_NAME = 'kv'
const HANDLE_KEY = 'installDir'

/* ------------------------------ 目录授权与校验 ------------------------------ */

export function canPickDirectory(): boolean {
  return typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function'
}

/** 弹出系统目录选择器（必须由用户点击触发） */
export async function pickExtensionDirectory(): Promise<DirHandleLike> {
  const picker = (window as PickerWindow).showDirectoryPicker
  if (!picker) throw new Error('当前浏览器不支持选择目录，请用新版 Chrome / Edge，或按下方手动步骤更新')
  return picker({ id: 'ugaeo-install-dir', mode: 'readwrite' })
}

function currentManifestKey(): string {
  try {
    return String(chrome.runtime.getManifest()?.key || '')
  } catch {
    return ''
  }
}

/** 校验所选目录确实是本扩展的安装目录（防选错文件夹被覆盖） */
export async function validateExtensionDirectory(
  dir: DirHandleLike,
  expectedKey?: string
): Promise<ExtensionDirInfo> {
  let text = ''
  try {
    const file = await (await dir.getFileHandle('manifest.json')).getFile()
    text = await file.text()
  } catch {
    throw new Error('所选目录里没有 manifest.json，请选择本扩展解压后的安装目录')
  }
  let manifest: { name?: string; version?: string; key?: string }
  try {
    manifest = JSON.parse(text) as { name?: string; version?: string; key?: string }
  } catch {
    throw new Error('所选目录的 manifest.json 无法解析，请确认选对了安装目录')
  }
  const key = expectedKey ?? currentManifestKey()
  if (key && manifest.key !== key) {
    throw new Error('这个目录不是本扩展的安装目录（manifest.key 与当前扩展不一致）')
  }
  if (!manifest.version) throw new Error('目录里的 manifest.json 缺少版本号')
  return { name: manifest.name || 'UG·AEO', version: manifest.version }
}

/** 询问 / 检查目录写入权限；interactive=false 时不会弹授权框 */
export async function ensureWritePermission(dir: DirHandleLike, interactive = true): Promise<boolean> {
  const descriptor = { mode: 'readwrite' as const }
  if (dir.queryPermission) {
    const state = await dir.queryPermission(descriptor)
    if (state === 'granted') return true
    if (!interactive) return false
  }
  if (dir.requestPermission) {
    const state = await dir.requestPermission(descriptor)
    return state === 'granted'
  }
  return !interactive
}

/* --------------------------- 目录句柄本地持久化（IDB） --------------------------- */

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexedDB 不可用'))
      return
    }
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('打开本地目录记录失败'))
  })
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openHandleDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(value, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('保存目录授权失败'))
  })
  db.close()
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openHandleDb()
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const request = tx.objectStore(STORE_NAME).get(key)
      request.onsuccess = () => resolve((request.result as T | undefined) ?? null)
      request.onerror = () => reject(request.error || new Error('读取目录授权失败'))
    })
  } finally {
    db.close()
  }
}

async function idbDelete(key: string): Promise<void> {
  const db = await openHandleDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error || new Error('清除目录授权失败'))
    })
  } finally {
    db.close()
  }
}

export async function saveUpdateDirectory(dir: DirHandleLike): Promise<void> {
  try {
    await idbSet(HANDLE_KEY, dir)
  } catch {
    // 存不下句柄不影响本次更新，只是下次需要重新选择目录
  }
}

export async function loadUpdateDirectory(): Promise<DirHandleLike | null> {
  try {
    return await idbGet<DirHandleLike>(HANDLE_KEY)
  } catch {
    return null
  }
}

export async function clearUpdateDirectory(): Promise<void> {
  try {
    await idbDelete(HANDLE_KEY)
  } catch {
    // 忽略
  }
}

/* --------------------------------- 下载与解压 --------------------------------- */

export interface DownloadSource {
  url: string
  headers?: Record<string, string>
}

async function downloadFromSource(
  source: DownloadSource,
  onProgress?: (loaded: number, total: number) => void
): Promise<Uint8Array> {
  const response = await fetch(source.url, {
    cache: 'no-store',
    ...(source.headers ? { headers: source.headers } : {}),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const total = Number(response.headers.get('content-length') || 0)
  if (!response.body) return new Uint8Array(await response.arrayBuffer())
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value?.length) {
      chunks.push(value)
      loaded += value.length
      onProgress?.(loaded, total)
    }
  }
  const out = new Uint8Array(loaded)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

/**
 * 下载 Release 资产，按来源顺序自动回退。
 *
 * 为什么有多个来源：部分网络连 github.com 直链会直接 Failed to fetch，
 * 但 api.github.com 的资产接口（带 Accept: application/octet-stream）可以正常跳转下载，
 * 所以优先走 API 来源，失败再退回直链。
 */
export async function downloadReleaseZip(
  sources: DownloadSource[] | string,
  onProgress?: (loaded: number, total: number) => void
): Promise<Uint8Array> {
  const list = (typeof sources === 'string' ? [{ url: sources }] : sources).filter(item => item.url)
  if (!list.length) throw new Error('没有可用的下载地址')
  const failures: string[] = []
  for (const source of list) {
    try {
      return await downloadFromSource(source, onProgress)
    } catch (error) {
      const message = (error as Error).message || '网络错误'
      failures.push(message)
    }
  }
  throw new Error(`下载更新包失败（${failures.join('；') || '网络不可达'}），请检查网络或手动下载 zip 覆盖`)
}

/** 解压更新包（只取文件，过滤目录；拒绝路径穿越） */
export async function extractUpdateZip(bytes: Uint8Array): Promise<PackageEntry[]> {
  const zip = await JSZip.loadAsync(bytes)
  const entries: PackageEntry[] = []
  for (const [rawPath, file] of Object.entries(zip.files)) {
    if (file.dir) continue
    const path = rawPath.replace(/\\/g, '/').replace(/^\.\//, '')
    if (!path || path.startsWith('/') || path.split('/').some(part => part === '..')) {
      throw new Error('更新包内存在非法路径，已中止更新')
    }
    const data = await file.async('uint8array')
    entries.push({ path, data })
  }
  if (!entries.length) throw new Error('更新包是空的')
  return entries
}

/** 校验更新包：manifest 必须在根目录、key 与当前扩展一致、版本与 Release 标注一致 */
export function inspectUpdatePackage(
  entries: PackageEntry[],
  expectedKey: string,
  expectedVersion: string
): { version: string; name: string } {
  const manifestEntry = entries.find(entry => entry.path === 'manifest.json')
  if (!manifestEntry) {
    throw new Error('更新包里没有根目录 manifest.json，请确认下载的是 Release 里的 zip 安装包')
  }
  let manifest: { name?: string; version?: string; key?: string }
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestEntry.data)) as {
      name?: string
      version?: string
      key?: string
    }
  } catch {
    throw new Error('更新包里的 manifest.json 无法解析，已中止更新')
  }
  if (expectedKey && manifest.key !== expectedKey) {
    throw new Error('更新包与当前扩展不是同一个 ID（manifest.key 不一致），已中止更新')
  }
  const version = normalizeVersion(manifest.version || '')
  if (!version) throw new Error('更新包缺少版本号，已中止更新')
  const expected = normalizeVersion(expectedVersion)
  if (expected && version !== expected) {
    throw new Error(`更新包版本（v${version}）与 Release 标注（v${expected}）不一致，已中止更新`)
  }
  return { version, name: manifest.name || 'UG·AEO' }
}

/* --------------------------------- 覆盖写入 --------------------------------- */

export async function writeEntriesToDirectory(
  dir: DirHandleLike,
  entries: PackageEntry[],
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  let done = 0
  for (const entry of entries) {
    const parts = entry.path.split('/')
    const fileName = parts.pop()
    if (!fileName) continue
    let target = dir
    for (const part of parts) {
      target = await target.getDirectoryHandle(part, { create: true })
    }
    const handle = await target.getFileHandle(fileName, { create: true })
    const writable = await handle.createWritable()
    const buffer = entry.data.buffer.slice(
      entry.data.byteOffset,
      entry.data.byteOffset + entry.data.byteLength
    ) as ArrayBuffer
    await writable.write(new Blob([buffer]))
    await writable.close()
    done += 1
    onProgress?.(done, entries.length)
  }
}

/** 一键原地更新：下载 → 解压 → 校验 → 覆盖写入（调用方随后执行 chrome.runtime.reload()） */
export async function applyInPlaceUpdate(options: {
  sources: DownloadSource[] | string
  expectedVersion: string
  dir: DirHandleLike
  onProgress?: (progress: UpdateProgress) => void
}): Promise<{ version: string; files: number }> {
  const { sources, expectedVersion, dir, onProgress } = options
  onProgress?.({ phase: 'download', message: '正在下载更新包…', loaded: 0, total: 0 })
  const bytes = await downloadReleaseZip(sources, (loaded, total) => {
    const text = total
      ? `正在下载 ${Math.min(100, Math.round((loaded / total) * 100))}%`
      : `已下载 ${(loaded / 1024).toFixed(0)} KB`
    onProgress?.({ phase: 'download', message: text, loaded, total })
  })
  onProgress?.({ phase: 'unzip', message: '正在解压更新包…' })
  const entries = await extractUpdateZip(bytes)
  onProgress?.({ phase: 'verify', message: '正在校验版本与扩展 ID…' })
  const pkg = inspectUpdatePackage(entries, currentManifestKey(), expectedVersion)
  onProgress?.({ phase: 'write', message: `正在写入 ${entries.length} 个文件…`, loaded: 0, total: entries.length })
  await writeEntriesToDirectory(dir, entries, (done, total) => {
    onProgress?.({ phase: 'write', message: `正在写入 ${done}/${total}`, loaded: done, total })
  })
  return { version: pkg.version, files: entries.length }
}
