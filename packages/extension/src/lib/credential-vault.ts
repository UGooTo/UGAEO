/**
 * AI 凭据保管
 *
 * 目标：让「AI Key 只填一次」，扩展更新、重装、换设备之后不用再复制粘贴。
 *
 * 三层，按可用性依次降级，任何一层坏掉都不影响发文：
 *   1. 本机 chrome.storage.local —— 默认，扩展 ID 固定后更新不会清空
 *   2. 账户服务（Casdoor 登录后按 sub 取）—— 配了服务端地址才启用，跨设备
 *   3. 都没有 —— 用户照旧在 AI 设置里手填，与以前一致
 *
 * 安全取舍：
 * - 服务端只存加密后的 Key，接口回掩码；插件拿到明文后只写在本地，不落日志
 * - Key 不上传到任何第三方，只有用户配置了自己的账户服务才会离开浏览器
 */
import { getAISettings, saveAISettings } from './ai-settings'
import { getAccessToken, type AccountSession } from './oidc'

const CREDENTIAL_KEY = 'ugaeoCredential'
const API_BASE_KEY = 'ugaeoAccountApiBase'

export interface StoredCredential {
  apiKey: string
  savedAt: number
  /** 最近一次与账户服务同步成功的时间；没有同步过则为 undefined */
  syncedAt?: number
}

/** 打码展示：sk-abcd…wxyz */
export function maskKey(key: string): string {
  const trimmed = key.trim()
  if (!trimmed) return ''
  if (trimmed.length <= 10) return `${trimmed.slice(0, 2)}****`
  return `${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`
}

export async function getAccountApiBase(): Promise<string> {
  const stored = await chrome.storage.local.get(API_BASE_KEY)
  return String(stored[API_BASE_KEY] || '').trim().replace(/\/+$/, '')
}

export async function setAccountApiBase(base: string): Promise<void> {
  const value = base.trim().replace(/\/+$/, '')
  if (!value) await chrome.storage.local.remove(API_BASE_KEY)
  else await chrome.storage.local.set({ [API_BASE_KEY]: value })
}

/** 本机保存的凭据 */
export async function loadLocalCredential(): Promise<StoredCredential | null> {
  const stored = await chrome.storage.local.get(CREDENTIAL_KEY)
  return (stored[CREDENTIAL_KEY] as StoredCredential) || null
}

/**
 * 读取可用凭据
 *
 * 顺序：本机 → 账户服务。账户服务失败时静默退回本机，绝不因为网络问题挡住用户。
 */
export async function loadCredential(): Promise<StoredCredential | null> {
  const local = await loadLocalCredential()
  if (local?.apiKey) return local

  const remote = await fetchRemoteCredential()
  if (remote) {
    const value: StoredCredential = { apiKey: remote, savedAt: Date.now(), syncedAt: Date.now() }
    await chrome.storage.local.set({ [CREDENTIAL_KEY]: value })
    return value
  }
  return null
}

/** 保存凭据：先写本机，再尽力同步到账户服务 */
export async function saveCredential(
  apiKey: string,
  options: { applyToAI?: boolean } = {},
): Promise<{ stored: boolean; synced: boolean; message?: string }> {
  const trimmed = apiKey.trim()
  if (!trimmed) throw new Error('Key 不能为空')

  const value: StoredCredential = { apiKey: trimmed, savedAt: Date.now() }
  const synced = await pushRemoteCredential(trimmed)
  if (synced) value.syncedAt = Date.now()

  await chrome.storage.local.set({ [CREDENTIAL_KEY]: value })

  if (options.applyToAI !== false) {
    const ai = await getAISettings()
    if (ai.apiKey !== trimmed) await saveAISettings({ ...ai, apiKey: trimmed })
  }

  return { stored: true, synced }
}

export async function clearCredential(): Promise<void> {
  await chrome.storage.local.remove(CREDENTIAL_KEY)
}

/**
 * 登录后把云端凭据灌进 AI 设置
 *
 * 只在「本机没填」时填：本机已有 Key 说明用户有明确选择，不能被云端覆盖。
 */
export async function restoreCredentialOnLogin(session: AccountSession | null): Promise<boolean> {
  if (!session) return false
  const local = await loadLocalCredential()
  const ai = await getAISettings()
  if (local?.apiKey) {
    if (ai.apiKey !== local.apiKey) await saveAISettings({ ...ai, apiKey: local.apiKey })
    return false
  }
  const remote = await fetchRemoteCredential()
  if (!remote) return false
  await chrome.storage.local.set({
    [CREDENTIAL_KEY]: { apiKey: remote, savedAt: Date.now(), syncedAt: Date.now() } satisfies StoredCredential,
  })
  if (ai.apiKey !== remote) await saveAISettings({ ...ai, apiKey: remote })
  return true
}

// ── 账户服务（未配置时全部跳过）─────────────────────────

async function authHeader(): Promise<string | null> {
  // 必须用 access_token：sub 只是标识符，任何知道它的人都能伪造
  const token = await getAccessToken()
  return token ? `Bearer ${token}` : null
}

async function fetchRemoteCredential(): Promise<string | null> {
  const base = await getAccountApiBase()
  if (!base) return null
  const auth = await authHeader()
  if (!auth) return null

  try {
    const response = await fetch(`${base}/api/v1/me/credential`, {
      headers: { Authorization: auth },
      cache: 'no-store',
    })
    if (!response.ok) return null
    const data = (await response.json()) as { apiKey?: string }
    return data.apiKey?.trim() || null
  } catch {
    return null
  }
}

async function pushRemoteCredential(apiKey: string): Promise<boolean> {
  const base = await getAccountApiBase()
  if (!base) return false
  const auth = await authHeader()
  if (!auth) return false

  try {
    const response = await fetch(`${base}/api/v1/me/credential`, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey }),
    })
    return response.ok
  } catch {
    return false
  }
}
