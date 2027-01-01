/**
 * API Key 保险箱（本地优先，密文随 Chrome 同步）
 *
 * 背景：`chrome.storage.local` 在「重新加载 / 覆盖升级」时保留，但「移除扩展」
 * 或换浏览器 / 换电脑时会随扩展 ID 一起清空，用户就得回平台重新复制 Key。
 *
 * 这里提供一层「口令加密的保险箱」：
 * - 热缓存（日常使用）：仍由 ai-settings 明文存 `chrome.storage.local`，本机不离开设备；
 * - 冷备份（保险箱）：用用户口令经 PBKDF2-SHA256 派生密钥，AES-256-GCM 加密 Key 后
 *   把密文信封写进 `chrome.storage.sync`，重装 / 换机后输入口令即可恢复；
 * - 口令本身不上传、不落盘；解锁后只暂存在 `chrome.storage.session`（内存，关浏览器即失效），
 *   用于同一会话里用户改 Key 时静默重加密。
 *
 * 这不是「防住能读你 Chrome 配置文件的人」——那样的人本来也能读到 local 里的明文 Key。
 * 它解决的是：卸载 / 重装 / 升级 / 换机后不必再回平台复制 Key，同时云端只看到密文。
 */

export const VAULT_STORAGE_KEY = 'aiKeyVault'
const VAULT_SESSION_KEY = 'aiKeyVaultSession'
export const VAULT_FILE_FORMAT = 'ugaeo-key-vault'
export const VAULT_DEFAULT_ITERATIONS = 310_000
export const VAULT_MIN_PASSPHRASE = 6

const AAD = new TextEncoder().encode('ugaeo-ai-key-vault:v1')

export interface KeyVaultEnvelope {
  v: 1
  kdf: 'PBKDF2-SHA256'
  iterations: number
  salt: string
  iv: string
  cipher: string
  updatedAt: number
  /** 只能用来在界面上认出「是哪把 Key」，前 4 后 4 打码，无法还原完整 Key */
  preview: string
}

export interface VaultStatus {
  exists: boolean
  unlocked: boolean
  preview: string
  updatedAt: number
}

export type VaultFail = { ok: false; error: string }

interface StorageAreaLike {
  get(keys: string | string[]): Promise<Record<string, unknown>>
  set(items: Record<string, unknown>): Promise<void>
  remove(keys: string | string[]): Promise<void>
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function subtle(): SubtleCrypto {
  const api = globalThis.crypto?.subtle
  if (!api) throw new Error('当前环境不支持 WebCrypto，无法使用密钥保险箱')
  return api
}

async function deriveVaultKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const baseKey = await subtle().importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as unknown as BufferSource, iterations },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

/** 与 ai-settings 的 maskApiKey 同一口径（这里单独实现，避免两个模块循环依赖） */
export function maskVaultKey(key: string): string {
  const value = (key || '').trim()
  if (!value) return ''
  if (value.length <= 8) return '••••'
  return `${value.slice(0, 4)}••••${value.slice(-4)}`
}

export function isVaultEnvelope(value: unknown): value is KeyVaultEnvelope {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    item.v === 1 &&
    item.kdf === 'PBKDF2-SHA256' &&
    typeof item.iterations === 'number' &&
    Number.isInteger(item.iterations) &&
    item.iterations > 0 &&
    typeof item.salt === 'string' &&
    item.salt.length > 0 &&
    typeof item.iv === 'string' &&
    item.iv.length > 0 &&
    typeof item.cipher === 'string' &&
    item.cipher.length > 0 &&
    typeof item.updatedAt === 'number' &&
    typeof item.preview === 'string'
  )
}

/** 加密：口令 → PBKDF2 派生 → AES-GCM 加密，产出可安全放进 sync 的信封 */
export async function encryptApiKey(
  apiKey: string,
  passphrase: string,
  iterations = VAULT_DEFAULT_ITERATIONS
): Promise<KeyVaultEnvelope> {
  const key = apiKey.trim()
  if (!key) throw new Error('API Key 不能为空')
  if (!passphrase) throw new Error('口令不能为空')
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16))
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const derived = await deriveVaultKey(passphrase, salt, iterations)
  const cipher = await subtle().encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource, additionalData: AAD },
    derived,
    new TextEncoder().encode(key)
  )
  return {
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    cipher: bytesToBase64(new Uint8Array(cipher)),
    updatedAt: Date.now(),
    preview: maskVaultKey(key),
  }
}

/** 解密：口令不对（或密文被改过）统一报「口令不正确」，不泄露细节 */
export async function decryptVaultEnvelope(envelope: KeyVaultEnvelope, passphrase: string): Promise<string> {
  if (!passphrase) throw new Error('请输入保险箱口令')
  try {
    const derived = await deriveVaultKey(passphrase, base64ToBytes(envelope.salt), envelope.iterations)
    const plain = await subtle().decrypt(
      {
        name: 'AES-GCM',
        iv: base64ToBytes(envelope.iv) as unknown as BufferSource,
        additionalData: AAD,
      },
      derived,
      base64ToBytes(envelope.cipher) as unknown as BufferSource
    )
    return new TextDecoder().decode(plain)
  } catch {
    throw new Error('口令不正确，无法解密保险箱')
  }
}

function syncArea(): StorageAreaLike | null {
  if (typeof chrome === 'undefined') return null
  const area = (chrome.storage as unknown as { sync?: StorageAreaLike })?.sync
  return area ?? null
}

function sessionArea(): StorageAreaLike | null {
  if (typeof chrome === 'undefined') return null
  const area = (chrome.storage as unknown as { session?: StorageAreaLike })?.session
  return area ?? null
}

// 浏览器不支持 storage.session 时的兜底：内存里记着，仅当前页面有效
let memoryPassphrase = ''

async function readSessionPassphrase(): Promise<string> {
  const area = sessionArea()
  if (area) {
    try {
      const res = await area.get(VAULT_SESSION_KEY)
      const record = res?.[VAULT_SESSION_KEY] as { passphrase?: string } | undefined
      if (typeof record?.passphrase === 'string' && record.passphrase) return record.passphrase
      return ''
    } catch {
      // 读 session 失败时退回内存
    }
  }
  return memoryPassphrase
}

async function writeSessionPassphrase(passphrase: string): Promise<void> {
  memoryPassphrase = passphrase
  const area = sessionArea()
  if (!area) return
  try {
    await area.set({ [VAULT_SESSION_KEY]: { passphrase, unlockedAt: Date.now() } })
  } catch {
    // 内存里有就够当前会话用
  }
}

async function clearSessionPassphrase(): Promise<void> {
  memoryPassphrase = ''
  const area = sessionArea()
  if (!area) return
  try {
    await area.remove(VAULT_SESSION_KEY)
  } catch {
    // 忽略
  }
}

export async function readVaultEnvelope(): Promise<KeyVaultEnvelope | null> {
  const area = syncArea()
  if (!area) return null
  try {
    const res = await area.get(VAULT_STORAGE_KEY)
    const value = res?.[VAULT_STORAGE_KEY]
    return isVaultEnvelope(value) ? value : null
  } catch {
    return null
  }
}

async function writeVaultEnvelope(envelope: KeyVaultEnvelope): Promise<void> {
  const area = syncArea()
  if (!area) throw new Error('当前环境不支持 Chrome 同步存储')
  await area.set({ [VAULT_STORAGE_KEY]: envelope })
}

export async function hasVault(): Promise<boolean> {
  return (await readVaultEnvelope()) !== null
}

export async function getVaultStatus(): Promise<VaultStatus> {
  const envelope = await readVaultEnvelope()
  if (!envelope) return { exists: false, unlocked: false, preview: '', updatedAt: 0 }
  const passphrase = await readSessionPassphrase()
  return { exists: true, unlocked: !!passphrase, preview: envelope.preview, updatedAt: envelope.updatedAt }
}

/**
 * 创建保险箱：加密当前 Key 并写入 sync，同时把口令放进本次浏览器会话（内存）
 * 以便同一会话里改 Key 时同步更新密文。
 */
export async function createVault(
  apiKey: string,
  passphrase: string,
  options: { iterations?: number } = {}
): Promise<{ ok: true; envelope: KeyVaultEnvelope } | VaultFail> {
  const key = (apiKey || '').trim()
  if (!key) return { ok: false, error: '先填写 API Key，再开启保险箱' }
  if (typeof passphrase !== 'string' || passphrase.length < VAULT_MIN_PASSPHRASE) {
    return { ok: false, error: `保险箱口令至少 ${VAULT_MIN_PASSPHRASE} 位` }
  }
  if (!syncArea()) return { ok: false, error: '当前环境不支持 Chrome 同步存储，请改用导出备份文件' }
  try {
    const envelope = await encryptApiKey(key, passphrase, options.iterations ?? VAULT_DEFAULT_ITERATIONS)
    await writeVaultEnvelope(envelope)
    await writeSessionPassphrase(passphrase)
    return { ok: true, envelope }
  } catch (error) {
    return { ok: false, error: `创建保险箱失败：${(error as Error).message}` }
  }
}

/** 用口令解开保险箱，返回 API Key（调用方负责写回 aiSettings；本模块不依赖 ai-settings） */
export async function unlockVault(passphrase: string): Promise<{ ok: true; apiKey: string } | VaultFail> {
  const envelope = await readVaultEnvelope()
  if (!envelope) return { ok: false, error: '这台设备上还没有找到密钥保险箱' }
  if (!passphrase) return { ok: false, error: '请输入保险箱口令' }
  try {
    const apiKey = await decryptVaultEnvelope(envelope, passphrase)
    await writeSessionPassphrase(passphrase)
    return { ok: true, apiKey }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

/** 锁定：清掉本次会话里的口令，密文与本地 Key 都不动 */
export async function lockVault(): Promise<void> {
  await clearSessionPassphrase()
}

/**
 * 本次会话已解锁时，直接用会话口令把 Key 取回来（例如用户误清空了输入框）。
 * 未解锁返回提示，不在这里做解密尝试。
 */
export async function restoreVaultKey(): Promise<{ ok: true; apiKey: string } | VaultFail> {
  const envelope = await readVaultEnvelope()
  if (!envelope) return { ok: false, error: '还没有创建密钥保险箱' }
  const passphrase = await readSessionPassphrase()
  if (!passphrase) return { ok: false, error: '保险箱已锁定，请输入口令解锁' }
  try {
    return { ok: true, apiKey: await decryptVaultEnvelope(envelope, passphrase) }
  } catch {
    return { ok: false, error: '保险箱口令已变更，请输入口令重新解锁' }
  }
}

/**
 * 保险箱已解锁时，把新 Key 重新加密写回（改 Key 后密文不落后）。
 * 返回 'same' 表示密文里已经是这把 Key，不做无谓的重写。
 */
export async function syncVaultIfUnlocked(
  apiKey: string
): Promise<'synced' | 'same' | 'locked' | 'no-vault' | 'error'> {
  const envelope = await readVaultEnvelope()
  if (!envelope) return 'no-vault'
  const key = (apiKey || '').trim()
  if (!key) return 'same'
  const passphrase = await readSessionPassphrase()
  if (!passphrase) return 'locked'
  try {
    const current = await decryptVaultEnvelope(envelope, passphrase)
    if (current === key) return 'same'
    const next = await encryptApiKey(key, passphrase)
    await writeVaultEnvelope(next)
    return 'synced'
  } catch {
    // 可能是其它设备刚换过口令 / 重建了保险箱：不覆盖，交给用户重新解锁
    return 'error'
  }
}

// 设置页每敲一个字就保存一次，这里防抖，避免每次按键都跑一遍 PBKDF2
let pendingKey: string | null = null
let pendingTimer: ReturnType<typeof setTimeout> | null = null

export function scheduleVaultSync(apiKey: string, delayMs = 900): void {
  if (!apiKey || !apiKey.trim()) return
  pendingKey = apiKey
  if (pendingTimer) clearTimeout(pendingTimer)
  pendingTimer = setTimeout(() => {
    pendingTimer = null
    const value = pendingKey
    pendingKey = null
    if (value) void syncVaultIfUnlocked(value).catch(() => undefined)
  }, delayMs)
}

/** 立即把待同步的 Key 写进保险箱（输入框失焦 / 弹窗关闭时调用） */
export async function flushVaultSync(): Promise<void> {
  if (pendingTimer) {
    clearTimeout(pendingTimer)
    pendingTimer = null
  }
  const value = pendingKey
  pendingKey = null
  if (value) await syncVaultIfUnlocked(value).catch(() => undefined)
}

/** 关闭保险箱：删掉 sync 里的密文与本次会话口令，不动本机已保存的 Key */
export async function removeVault(): Promise<boolean> {
  if (pendingTimer) {
    clearTimeout(pendingTimer)
    pendingTimer = null
  }
  pendingKey = null
  await clearSessionPassphrase()
  const area = syncArea()
  if (!area) return false
  try {
    await area.remove(VAULT_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}

/* ------------------------------ 备份文件 ------------------------------ */

export function serializeVaultFile(envelope: KeyVaultEnvelope): string {
  return JSON.stringify(
    { format: VAULT_FILE_FORMAT, version: 1, exportedAt: Date.now(), vault: envelope },
    null,
    2
  )
}

export function parseVaultFile(text: string): KeyVaultEnvelope | null {
  try {
    const data = JSON.parse(text) as { format?: unknown; vault?: unknown }
    if (data?.format !== VAULT_FILE_FORMAT) return null
    return isVaultEnvelope(data.vault) ? data.vault : null
  } catch {
    return null
  }
}

/**
 * 导入备份文件：只是把文件里的密文信封放进 sync，随后仍需口令解锁。
 * 文件本身不含口令，拿到文件也解不出 Key。
 */
export async function importVaultEnvelope(text: string): Promise<{ ok: true; envelope: KeyVaultEnvelope } | VaultFail> {
  const envelope = parseVaultFile(text)
  if (!envelope) return { ok: false, error: '这不是有效的密钥保险箱备份文件' }
  if (!syncArea()) return { ok: false, error: '当前环境不支持 Chrome 同步存储' }
  try {
    await writeVaultEnvelope(envelope)
    // 换了一份密文，旧口令不一定还对，先锁上让用户用对应口令解锁
    await clearSessionPassphrase()
    return { ok: true, envelope }
  } catch (error) {
    return { ok: false, error: `导入失败：${(error as Error).message}` }
  }
}
