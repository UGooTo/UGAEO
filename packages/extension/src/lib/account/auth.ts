/**
 * UG 通行证客户端（M7）
 *
 * 公开客户端 + 授权码 + PKCE（S256），通过 chrome.identity.launchWebAuthFlow 走 OAuth：
 * 授权页里用邮箱验证码或 Passkey 登录 → 回跳带 code → 本地换 token → 存 accountSession。
 * access token 15 分钟有效，过期前自动用 refresh token 续（服务端旋转、旧 refresh 立即失效）。
 */
import { ACCOUNT_API_ORIGIN, ACCOUNT_SCOPES, ACCOUNT_SESSION_KEY, OIDC_CLIENT_ID } from './config'

export interface AccountUser {
  id: string
  email: string
  name?: string | null
}

export interface AccountSession {
  accessToken: string
  refreshToken: string
  /** access token 过期时间（毫秒时间戳） */
  expiresAt: number
  user: AccountUser
  scope?: string
  updatedAt: number
}

export interface LoginOptions {
  origin?: string
  redirectUri?: string
  /** 测试注入：覆盖 launchWebAuthFlow */
  launch?: (url: string) => Promise<string | undefined>
  now?: number
}

export interface RefreshResult {
  access_token: string
  refresh_token: string
  expires_in: number
  scope?: string
}

function originOf(options?: { origin?: string }): string {
  return (options?.origin || ACCOUNT_API_ORIGIN).replace(/\/+$/, '')
}

function getRedirectUri(explicit?: string): string {
  if (explicit) return explicit
  const identity = (globalThis as { chrome?: { identity?: { getRedirectURL?: () => string } } }).chrome?.identity
  if (identity?.getRedirectURL) return identity.getRedirectURL()
  throw new Error('当前环境不支持 chrome.identity，无法发起登录')
}

function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64urlFromString(value: string): string {
  let binary = ''
  const bytes = new TextEncoder().encode(value)
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function randomVerifier(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return base64url(bytes)
}

export async function challengeFromVerifier(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64url(new Uint8Array(digest))
}

export function buildAuthUrl(input: {
  origin: string
  redirectUri: string
  state: string
  codeChallenge: string
  clientId?: string
  scopes?: string
}): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId || OIDC_CLIENT_ID,
    redirect_uri: input.redirectUri,
    scope: input.scopes || ACCOUNT_SCOPES,
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: 'S256',
  })
  return `${originOf({ origin: input.origin })}/oauth/auth?${params.toString()}`
}

export function parseAuthCallback(callbackUrl: string, expectedState: string): { code: string } {
  let url: URL
  try {
    url = new URL(callbackUrl)
  } catch {
    throw new Error('登录回调地址无效')
  }
  const error = url.searchParams.get('error')
  if (error) throw new Error(error === 'access_denied' ? '已取消登录' : `登录失败：${error}`)
  if (url.searchParams.get('state') !== expectedState) throw new Error('登录状态校验失败，请重试')
  const code = url.searchParams.get('code')
  if (!code) throw new Error('登录回调缺少授权码')
  return { code }
}

export async function getStoredSession(): Promise<AccountSession | null> {
  try {
    const stored = await chrome.storage.local.get(ACCOUNT_SESSION_KEY)
    const session = stored[ACCOUNT_SESSION_KEY] as AccountSession | undefined
    if (!session?.accessToken || !session.refreshToken) return null
    return session
  } catch {
    return null
  }
}

export async function saveSession(session: AccountSession): Promise<void> {
  await chrome.storage.local.set({ [ACCOUNT_SESSION_KEY]: session })
}

export async function clearSession(): Promise<void> {
  await chrome.storage.local.remove(ACCOUNT_SESSION_KEY)
}

async function requestToken(origin: string, payload: Record<string, string>): Promise<RefreshResult> {
  const response = await fetch(`${origin}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ ...payload, client_id: OIDC_CLIENT_ID }),
  })
  const data = (await response.json().catch(() => ({}))) as Partial<RefreshResult> & { error?: string }
  if (!response.ok || !data.access_token || !data.refresh_token) {
    throw new Error(data.error === 'invalid_grant' ? '登录已过期，请重新登录' : data.error || '获取登录凭据失败')
  }
  return data as RefreshResult
}

async function fetchProfile(origin: string, accessToken: string): Promise<AccountUser> {
  const response = await fetch(`${origin}/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  })
  if (!response.ok) throw new Error('读取账号资料失败')
  const data = (await response.json()) as { sub?: string; email?: string; name?: string | null }
  if (!data.sub || !data.email) throw new Error('账号资料不完整')
  return { id: data.sub, email: data.email, name: data.name || null }
}

/** 完整登录流程：PKCE 授权 → 换 token → 拉资料 → 落本地 session */
export async function loginWithAccount(options: LoginOptions = {}): Promise<AccountSession> {
  const origin = originOf(options)
  const redirectUri = getRedirectUri(options.redirectUri)
  const verifier = randomVerifier()
  const state = randomVerifier().slice(0, 24)
  const challenge = await challengeFromVerifier(verifier)
  const authUrl = buildAuthUrl({ origin, redirectUri, state, codeChallenge: challenge })

  const launch = options.launch || ((url: string) => {
    const identity = (globalThis as { chrome?: { identity?: { launchWebAuthFlow?: (opts: { url: string; interactive: boolean }) => Promise<string | undefined> } } }).chrome?.identity
    if (!identity?.launchWebAuthFlow) throw new Error('当前浏览器不支持授权窗口')
    return identity.launchWebAuthFlow({ url, interactive: true })
  })

  const callbackUrl = await launch(authUrl)
  if (!callbackUrl) throw new Error('登录窗口已关闭')
  const { code } = parseAuthCallback(callbackUrl, state)
  const tokens = await requestToken(origin, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  })
  const user = await fetchProfile(origin, tokens.access_token)
  const now = options.now ?? Date.now()
  const session: AccountSession = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: now + (tokens.expires_in || 900) * 1000,
    user,
    ...(tokens.scope ? { scope: tokens.scope } : {}),
    updatedAt: now,
  }
  await saveSession(session)
  return session
}

/** 用 refresh token 续期（服务端旋转：拿到新 refresh 就覆盖本地） */
export async function refreshSession(options: { origin?: string; now?: number } = {}): Promise<AccountSession | null> {
  const current = await getStoredSession()
  if (!current?.refreshToken) return null
  const origin = originOf(options)
  try {
    const tokens = await requestToken(origin, {
      grant_type: 'refresh_token',
      refresh_token: current.refreshToken,
    })
    const now = options.now ?? Date.now()
    const next: AccountSession = {
      ...current,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: now + (tokens.expires_in || 900) * 1000,
      ...(tokens.scope ? { scope: tokens.scope } : {}),
      updatedAt: now,
    }
    await saveSession(next)
    return next
  } catch {
    await clearSession()
    return null
  }
}

/** 取可用的 access token：快过期（60 秒内）自动续期 */
export async function getValidAccessToken(now = Date.now()): Promise<string | null> {
  const session = await getStoredSession()
  if (!session) return null
  if (session.expiresAt - now > 60_000) return session.accessToken
  const refreshed = await refreshSession({ now })
  return refreshed?.accessToken || null
}

export interface AccountRequestResult<T> {
  ok: boolean
  data?: T
  error?: string
  status?: number
}

/** 带鉴权的账号 API 调用：401 时强制续期重试一次 */
export async function accountRequest<T>(
  path: string,
  init: RequestInit = {},
  options: { origin?: string } = {}
): Promise<AccountRequestResult<T>> {
  const origin = originOf(options)
  const call = async (forceRefresh: boolean): Promise<Response> => {
    let token: string | null
    if (forceRefresh) {
      const refreshed = await refreshSession(options)
      token = refreshed?.accessToken || null
    } else {
      token = await getValidAccessToken()
    }
    const headers = new Headers(init.headers)
    if (token) headers.set('Authorization', `Bearer ${token}`)
    if (init.body) headers.set('Content-Type', 'application/json')
    return fetch(`${origin}${path}`, { ...init, headers })
  }
  try {
    let response = await call(false)
    if (response.status === 401) response = await call(true)
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; data?: T; user?: T }
    if (!response.ok || body.ok === false) {
      return { ok: false, status: response.status, error: body.error || `请求失败（HTTP ${response.status}）` }
    }
    return { ok: true, status: response.status, data: (body.data ?? body.user ?? body) as T }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

/** 退出登录：吊销 refresh token 并清除本地会话 */
export async function logoutAccount(options: { origin?: string } = {}): Promise<void> {
  const current = await getStoredSession()
  const origin = originOf(options)
  if (current?.refreshToken) {
    try {
      await fetch(`${origin}/oauth/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: current.refreshToken }),
      })
    } catch {
      // 吊销失败也清理本地，避免用户卡在已登录状态
    }
  }
  await clearSession()
}
