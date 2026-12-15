/**
 * Casdoor 登录（OIDC Authorization Code + PKCE）
 *
 * 为什么不用 oidc-client-ts 的 UserManager：
 * 它的登录依赖 `window.location.assign` 跳转，在扩展里会把控制台/弹窗整页弄没。
 * 扩展必须用 `chrome.identity.launchWebAuthFlow` 弹独立窗口，所以授权码这段自己写；
 * 会话模型仍用它导出的 `User`（序列化、过期判断、profile 解析），只使用公开 API。
 *
 * 为什么是 PKCE 而不是 client_secret：
 * 扩展是**公开客户端** —— 安装包能被解压，写进去的 secret 等于公开。
 * Casdoor 里那个 Client Secret 只用于服务端，绝不能进插件。
 *
 * redirect_uri 固定为 `https://<扩展ID>.chromiumapp.org/`：
 * 扩展 ID 由 manifest.key 固定（eejeckifacnncahjnbhnnpgmhcpbgdlb），
 * **这个地址必须加进 Casdoor 应用的 Redirect URLs**，否则回调会被拒。
 */
import { User, type IdTokenClaims } from 'oidc-client-ts'

export const OIDC_AUTHORITY = 'https://auth.ugooto.cn'
/** Casdoor 应用的 Client ID（公开信息，不是密钥） */
export const OIDC_CLIENT_ID = '973ad1e999833685f59a'
const SCOPE = 'openid profile email'
/**
 * 业务账号所属组织
 *
 * 插件注册/登录的账套都在这个组织下（超管 admin 在 built-in，只用于 Casdoor 后台）。
 * 登录必须显式指定组织：Casdoor 的登录页默认按 built-in 查用户，
 * 不带参数会报「用户不存在，请在用户名处输入 <组织名>/<用户名>」。
 */
export const OIDC_ORGANIZATION = 'UG·AEO'

const SESSION_KEY = 'ugaeoOidcSession'
const PKCE_KEY = 'ugaeoOidcPkce'
const DISCOVERY_KEY = 'ugaeoOidcDiscovery'
const CACHE_KEY = 'ugaeoAccount'
const DISCOVERY_TTL = 24 * 60 * 60 * 1000

export interface AccountSession {
  /** OIDC 的 sub：唯一用户 ID，也是账户服务里的主键 */
  sub: string
  email: string
  name: string
  picture: string
  /** ID Token 过期时间（毫秒时间戳） */
  expiresAt: number
}

/** Casdoor 的固定端点：写死可省掉一次 discovery 请求（登录前的等待少一截） */
const AUTH_ENDPOINT = `${OIDC_AUTHORITY}/login/oauth/authorize`
const TOKEN_ENDPOINT = `${OIDC_AUTHORITY}/api/login/oauth/access_token`

interface OidcEndpoints {
  authorization_endpoint: string
  token_endpoint: string
  userinfo_endpoint?: string
  end_session_endpoint?: string
  issuer?: string
  fetchedAt: number
}

/** 扩展 ID 固定（manifest.key）后的回调地址常量，供没有 identity 权限时兜底展示 */
export const DEFAULT_REDIRECT_URI = 'https://eejeckifacnncahjnbhnnpgmhcpbgdlb.chromiumapp.org/'


/** launchWebAuthFlow 用的回调地址；扩展 ID 固定时它也是固定的 */
export function getRedirectUri(): string {
  try {
    return chrome.identity.getRedirectURL()
  } catch {
    return ''
  }
}

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  bytes.forEach(byte => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function randomToken(size = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(size)))
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
}

/** 解码 JWT 载荷（不验签：token 走 TLS 直连端点，客户端只做声明校验） */
function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const part = token.split('.')[1] || ''
    const padded = part.replace(/-/g, '+').replace(/_/g, '/')
    const json = decodeURIComponent(
      atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
        .split('')
        .map(char => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join(''),
    )
    return JSON.parse(json) as Record<string, unknown>
  } catch {
    return {}
  }
}

async function getEndpoints(): Promise<OidcEndpoints> {
  // 已知端点直接用，只有它们变了才回退到 discovery
  const known: OidcEndpoints = {
    authorization_endpoint: AUTH_ENDPOINT,
    token_endpoint: TOKEN_ENDPOINT,
    fetchedAt: Date.now(),
  }
  return known
}

async function getEndpointsViaDiscovery(): Promise<OidcEndpoints> {
  const stored = await chrome.storage.local.get(DISCOVERY_KEY)
  const cached = stored[DISCOVERY_KEY] as OidcEndpoints | undefined
  if (cached && Date.now() - cached.fetchedAt < DISCOVERY_TTL && cached.token_endpoint) {
    return cached
  }

  const response = await fetch(`${OIDC_AUTHORITY}/.well-known/openid-configuration`, {
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`无法读取 Casdoor 配置（${response.status}）`)

  const meta = (await response.json()) as Omit<OidcEndpoints, 'fetchedAt'>
  if (!meta.authorization_endpoint || !meta.token_endpoint) {
    throw new Error('Casdoor 的 OIDC 配置缺少端点')
  }
  const next: OidcEndpoints = { ...meta, fetchedAt: Date.now() }
  await chrome.storage.local.set({ [DISCOVERY_KEY]: next })
  return next
}

function launchAuth(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow({ url, interactive: true }, callbackUrl => {
      const error = chrome.runtime.lastError?.message
      if (error) {
        reject(new Error(error.includes('did not approve') ? '登录已取消' : error))
        return
      }
      if (!callbackUrl) {
        reject(new Error('授权窗口没有返回结果'))
        return
      }
      resolve(callbackUrl)
    })
  })
}

function toSession(user: User): AccountSession {
  const profile = (user.profile || {}) as Record<string, unknown>
  return {
    sub: String(profile.sub || ''),
    email: String(profile.email || ''),
    name: String(profile.name || profile.preferred_username || ''),
    picture: String(profile.picture || ''),
    expiresAt: user.expires_at ? user.expires_at * 1000 : Date.now() + 3600_000,
  }
}

async function readUser(): Promise<User | null> {
  const stored = await chrome.storage.local.get(SESSION_KEY)
  const raw = stored[SESSION_KEY] as string | undefined
  if (!raw) return null
  try {
    return User.fromStorageString(raw)
  } catch {
    return null
  }
}

async function writeUser(user: User): Promise<void> {
  await chrome.storage.local.set({ [SESSION_KEY]: user.toStorageString() })
}

/** 登录：弹授权窗 → 校验 state / nonce → 换 token → 落地会话 */
export async function signIn(): Promise<AccountSession> {
  const redirectUri = getRedirectUri()
  if (!redirectUri) throw new Error('当前环境不支持扩展授权（缺少 identity 权限）')

  const endpoints = await getEndpoints()
  const state = randomToken(16)
  const nonce = randomToken(16)
  const verifier = randomToken(48)
  const challenge = await challengeFor(verifier)

  await chrome.storage.local.set({ [PKCE_KEY]: { state, nonce, verifier, redirectUri, at: Date.now() } })

  const authUrl = new URL(endpoints.authorization_endpoint)
  authUrl.searchParams.set('client_id', OIDC_CLIENT_ID)
  authUrl.searchParams.set('redirect_uri', redirectUri)
  authUrl.searchParams.set('response_type', 'code')
  authUrl.searchParams.set('scope', SCOPE)
  authUrl.searchParams.set('state', state)
  authUrl.searchParams.set('nonce', nonce)
  authUrl.searchParams.set('code_challenge', challenge)
  authUrl.searchParams.set('code_challenge_method', 'S256')
  authUrl.searchParams.set('organization', OIDC_ORGANIZATION)

  const callbackUrl = await launchAuth(authUrl.toString())
  const params = new URL(callbackUrl).searchParams
  const returnedState = params.get('state')
  const code = params.get('code')
  const authError = params.get('error')

  const stored = (await chrome.storage.local.get(PKCE_KEY))[PKCE_KEY] as
    | { state: string; nonce: string; verifier: string; redirectUri: string }
    | undefined
  await chrome.storage.local.remove(PKCE_KEY)

  if (authError) throw new Error(`授权被拒绝：${params.get('error_description') || authError}`)
  if (!stored) throw new Error('授权状态已失效，请重试')
  if (returnedState !== stored.state) throw new Error('state 不匹配，可能是伪造回调，已终止')
  if (!code) throw new Error('回调里没有授权码')

  const tokenResponse = await fetch(endpoints.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: stored.redirectUri,
      client_id: OIDC_CLIENT_ID,
      code_verifier: stored.verifier,
    }),
  })
  const token = (await tokenResponse.json()) as Record<string, unknown>
  if (!tokenResponse.ok || token.error) {
    throw new Error(`换取令牌失败：${token.error_description || token.error || tokenResponse.status}`)
  }
  if (!token.id_token) throw new Error('Casdoor 没有返回 id_token')

  const claims = decodeJwtPayload(String(token.id_token))
  if (claims.iss && String(claims.iss).replace(/\/$/, '') !== OIDC_AUTHORITY.replace(/\/$/, '')) {
    throw new Error('id_token 的签发方不匹配')
  }
  // Casdoor 的 aud 可能是字符串，也可能是数组（多受众），两种都要认
  const audience = claims.aud
  const audienceList = Array.isArray(audience) ? audience.map(String) : audience ? [String(audience)] : []
  if (audienceList.length > 0 && !audienceList.includes(OIDC_CLIENT_ID)) {
    throw new Error('id_token 的受众不匹配')
  }
  if (claims.nonce && claims.nonce !== stored.nonce) {
    throw new Error('id_token 的 nonce 不匹配，已终止')
  }
  const exp = Number(claims.exp || 0)
  if (exp && exp * 1000 < Date.now()) throw new Error('id_token 已过期')

  const user = new User({
    id_token: String(token.id_token),
    access_token: String(token.access_token || ''),
    refresh_token: token.refresh_token ? String(token.refresh_token) : undefined,
    token_type: String(token.token_type || 'Bearer'),
    scope: String(token.scope || SCOPE),
    expires_at: token.expires_in ? Math.floor(Date.now() / 1000) + Number(token.expires_in) : exp,
    profile: claims as unknown as IdTokenClaims,
  })
  await writeUser(user)

  const session = toSession(user)
  if (!session.sub) throw new Error('Casdoor 没有返回 sub，无法确定用户身份')
  return session
}

/** 用 refresh token 续期；失败返回 null，由调用方清空会话 */
async function refresh(user: User): Promise<User | null> {
  if (!user.refresh_token) return null
  try {
    const endpoints = await getEndpoints()
    const response = await fetch(endpoints.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: user.refresh_token,
        client_id: OIDC_CLIENT_ID,
      }),
    })
    const token = (await response.json()) as Record<string, unknown>
    if (!response.ok || token.error) return null

    const claims = token.id_token ? decodeJwtPayload(String(token.id_token)) : user.profile
    const next = new User({
      id_token: token.id_token ? String(token.id_token) : user.id_token,
      access_token: String(token.access_token || user.access_token),
      refresh_token: token.refresh_token ? String(token.refresh_token) : user.refresh_token,
      token_type: String(token.token_type || 'Bearer'),
      scope: String(token.scope || user.scope),
      expires_at: token.expires_in
        ? Math.floor(Date.now() / 1000) + Number(token.expires_in)
        : user.expires_at,
      profile: claims as unknown as IdTokenClaims,
    })
    await writeUser(next)
    return next
  } catch {
    return null
  }
}

/** 读当前会话；过期就用 refresh token 续一次 */
export async function getSession(): Promise<AccountSession | null> {
  const user = await readUser()
  if (!user) return null
  if (user.expired) {
    const renewed = await refresh(user)
    return renewed ? toSession(renewed) : null
  }
  return toSession(user)
}

/** 取 access token（调账户服务时用；sub 只是标识符，不能当 Bearer） */
export async function getAccessToken(): Promise<string | null> {
  const user = await readUser()
  if (!user) return null
  if (!user.expired) return user.access_token || null
  const renewed = await refresh(user)
  return renewed?.access_token || null
}

export async function signOut(): Promise<void> {
  await chrome.storage.local.remove([SESSION_KEY, PKCE_KEY, CACHE_KEY])
}

/** 缓存一份精简会话，供 UI 秒开（真值以 SESSION_KEY 为准） */
export async function cacheSession(session: AccountSession | null): Promise<void> {
  if (!session) {
    await chrome.storage.local.remove(CACHE_KEY)
    return
  }
  await chrome.storage.local.set({ [CACHE_KEY]: session })
}

export async function readCachedSession(): Promise<AccountSession | null> {
  const stored = await chrome.storage.local.get(CACHE_KEY)
  return (stored[CACHE_KEY] as AccountSession) || null
}

/** 订阅登录态变化（跨页面同步） */
export function onAccountChange(handler: (session: AccountSession | null) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== 'local' || !changes[CACHE_KEY]) return
    handler((changes[CACHE_KEY].newValue as AccountSession) || null)
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}
