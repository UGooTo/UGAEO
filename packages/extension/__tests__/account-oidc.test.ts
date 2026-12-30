import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  accountRequest,
  buildAuthUrl,
  challengeFromVerifier,
  clearSession,
  getStoredSession,
  getValidAccessToken,
  loginWithAccount,
  logoutAccount,
  parseAuthCallback,
  refreshSession,
  saveSession,
  type AccountSession,
} from '../src/lib/account/auth'
import { ACCOUNT_SESSION_KEY, OIDC_CLIENT_ID } from '../src/lib/account/config'

const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8')
const REDIRECT = 'https://mockext.chromiumapp.org/'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

beforeEach(async () => {
  await chrome.storage.local.remove([ACCOUNT_SESSION_KEY, 'telemetryEnabled', 'telemetryQueue'])
  ;(globalThis as any).chrome.identity = {
    getRedirectURL: () => REDIRECT,
    launchWebAuthFlow: vi.fn(),
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete (globalThis as any).chrome.identity
})

describe('PKCE 与授权地址', () => {
  it('challenge 是 verifier 的 S256 base64url，地址带 PKCE 且没有 client_secret', async () => {
    const verifier = 'abc123_verifier_with-enough-length-0123456789'
    const challenge = await challengeFromVerifier(verifier)
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const url = new URL(
      buildAuthUrl({ origin: 'https://auth.test', redirectUri: REDIRECT, state: 's1', codeChallenge: challenge })
    )
    expect(url.origin).toBe('https://auth.test')
    expect(url.pathname).toBe('/oauth/auth')
    expect(url.searchParams.get('client_id')).toBe(OIDC_CLIENT_ID)
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('code_challenge')).toBe(challenge)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('scope')).toContain('offline_access')
    expect(url.toString()).not.toContain('client_secret')
  })

  it('回调校验 state 并处理取消', () => {
    expect(parseAuthCallback(`${REDIRECT}?code=abc&state=s1`, 's1')).toEqual({ code: 'abc' })
    expect(() => parseAuthCallback(`${REDIRECT}?code=abc&state=other`, 's1')).toThrow('状态校验失败')
    expect(() => parseAuthCallback(`${REDIRECT}?error=access_denied`, 's1')).toThrow('已取消登录')
    expect(() => parseAuthCallback(`${REDIRECT}?state=s1`, 's1')).toThrow('缺少授权码')
  })
})

describe('登录 / 续期 / 登出（mock 服务）', () => {
  it('launchWebAuthFlow → 换 token → 拉资料 → 存 accountSession', async () => {
    let authUrl = ''
    ;(chrome.identity.launchWebAuthFlow as any).mockImplementation(async (opts: { url: string }) => {
      authUrl = opts.url
      const state = new URL(opts.url).searchParams.get('state')!
      return `${REDIRECT}?code=code-1&state=${state}`
    })
    const fetchMock = vi.fn(async (input: any, init?: any) => {
      const url = String(input)
      if (url.endsWith('/oauth/token')) {
        const body = JSON.parse(String(init.body))
        expect(body).toMatchObject({ grant_type: 'authorization_code', code: 'code-1', redirect_uri: REDIRECT, client_id: OIDC_CLIENT_ID })
        expect(body.code_verifier).toBeTruthy()
        expect(body).not.toHaveProperty('client_secret')
        return jsonResponse({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 900, scope: 'openid profile offline_access usage' })
      }
      if (url.endsWith('/oauth/userinfo')) {
        expect(init.headers.Authorization).toBe('Bearer access-1')
        return jsonResponse({ sub: 'u1', email: 'alice@example.com', name: 'Alice' })
      }
      return jsonResponse({}, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const session = await loginWithAccount({ origin: 'https://auth.test', now: 1_000_000 })
    expect(authUrl).toContain('https://auth.test/oauth/auth?')
    expect(session).toMatchObject({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresAt: 1_900_000,
      user: { id: 'u1', email: 'alice@example.com', name: 'Alice' },
    })
    const stored = await getStoredSession()
    expect(stored).toEqual(session)
  })

  it('用户关闭授权窗口时报错且不落 session', async () => {
    ;(chrome.identity.launchWebAuthFlow as any).mockResolvedValue(undefined)
    await expect(loginWithAccount({ origin: 'https://auth.test' })).rejects.toThrow('登录窗口已关闭')
    expect(await getStoredSession()).toBeNull()
  })

  it('access 快过期时自动用 refresh 续期并覆盖本地 refresh', async () => {
    const current: AccountSession = {
      accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: 1_000_000,
      user: { id: 'u1', email: 'a@b.com' }, updatedAt: 1,
    }
    await saveSession(current)
    const fetchMock = vi.fn(async () => jsonResponse({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 900 }))
    vi.stubGlobal('fetch', fetchMock)

    const token = await getValidAccessToken(1_000_000)
    expect(token).toBe('new-access')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const stored = await getStoredSession()
    expect(stored?.refreshToken).toBe('new-refresh')
    expect(stored?.expiresAt).toBe(1_900_000)
  })

  it('refresh 失败时清掉本地 session', async () => {
    await saveSession({
      accessToken: 'old', refreshToken: 'bad', expiresAt: 0, user: { id: 'u1', email: 'a@b.com' }, updatedAt: 1,
    })
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'invalid_grant' }, 400)))
    const refreshed = await refreshSession({ origin: 'https://auth.test', now: 5000 })
    expect(refreshed).toBeNull()
    expect(await getStoredSession()).toBeNull()
  })

  it('登出会吊销 refresh token 并清理本地', async () => {
    await saveSession({
      accessToken: 'a', refreshToken: 'refresh-x', expiresAt: Date.now() + 600_000, user: { id: 'u1', email: 'a@b.com' }, updatedAt: 1,
    })
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    await logoutAccount({ origin: 'https://auth.test' })
    expect(fetchMock).toHaveBeenCalledWith('https://auth.test/oauth/revoke', expect.objectContaining({ method: 'POST' }))
    expect(await getStoredSession()).toBeNull()
  })

  it('accountRequest 遇 401 自动续期并重试一次', async () => {
    await saveSession({
      accessToken: 'stale', refreshToken: 'refresh-1', expiresAt: Date.now() + 600_000, user: { id: 'u1', email: 'a@b.com' }, updatedAt: 1,
    })
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input)
        if (url.endsWith('/oauth/token')) {
          return jsonResponse({ access_token: 'fresh', refresh_token: 'refresh-2', expires_in: 900 })
        }
        calls += 1
        if (calls === 1) return jsonResponse({ ok: false, error: 'unauthorized' }, 401)
        expect(new Headers(init.headers).get('Authorization')).toBe('Bearer fresh')
        return jsonResponse({ ok: true, data: { id: 'u1', email: 'a@b.com' } })
      })
    )
    const res = await accountRequest<{ email: string }>('/api/me', {}, { origin: 'https://auth.test' })
    expect(res.ok).toBe(true)
    expect(res.data?.email).toBe('a@b.com')
    expect(calls).toBe(2)
    await clearSession()
  })
})

describe('旧 Casdoor 已下线且无密钥泄漏', () => {
  it('旧文件已删除，新客户端只使用公开客户端 + PKCE', () => {
    for (const file of [
      'src/lib/casdoor.ts',
      'src/lib/oidc.ts',
      'src/lib/credential-vault.ts',
      'src/console/components/UserMenu.tsx',
      'src/console/pages/Profile.tsx',
    ]) {
      expect(existsSync(resolve(__dirname, '..', file)), `${file} 应已删除`).toBe(false)
    }
    const auth = read('src/lib/account/auth.ts')
    expect(auth).toContain('code_challenge_method')
    expect(auth).toContain('S256')
    expect(auth).not.toMatch(/client_secret\s*:/)
    expect(auth.includes('e44038a92e467b879bdca0318bf2fe1b4098272c')).toBe(false)
  })

  it('manifest 仍固定 key 且含 identity 权限', () => {
    const manifest = JSON.parse(read('manifest.json')) as { key?: string; permissions?: string[] }
    expect(manifest.key).toBeTruthy()
    expect(manifest.permissions).toContain('identity')
  })

  it('公式与代码块的提取顺序保持不变', () => {
    const processor = read('src/lib/content-processor.ts')
    expect(processor.indexOf('normalizeMathFormulas(container)')).toBeLessThan(
      processor.indexOf("removeElements(container, ['iframe', 'script', 'style', 'noscript'])")
    )
  })
})
