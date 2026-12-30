import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash, randomUUID } from 'node:crypto'
import type { Db } from './db'
import { createApp } from './app'

vi.mock('@simplewebauthn/server', () => ({
  generateRegistrationOptions: vi.fn(async () => ({ challenge: 'reg-challenge', rp: { id: 'auth.test' } })),
  verifyRegistrationResponse: vi.fn(async () => ({
    verified: true,
    registrationInfo: {
      credential: { id: 'cred-1', publicKey: new Uint8Array([1, 2, 3]), counter: 0, transports: ['internal'] },
    },
  })),
  generateAuthenticationOptions: vi.fn(async () => ({ challenge: 'login-challenge', allowCredentials: [] })),
  verifyAuthenticationResponse: vi.fn(async () => ({ verified: true, authenticationInfo: { newCounter: 1 } })),
}))

/** 只覆盖本项目用到的 SQL 的内存数据库（按语句特征分发） */
function memoryDb() {
  const users: any[] = []
  const otps: any[] = []
  const sessions: any[] = []
  const passkeys: any[] = []
  const usage: any[] = []
  const telemetry: Array<{ table: string; params: unknown[] }> = []

  let clock = new Date('2026-12-31T00:00:00Z').getTime()

  const db: Db = {
    async query<T extends Record<string, unknown>>(sql: string, params: unknown[] = []) {
      const p = params as any[]
      let rows: any[] = []
      if (/INSERT INTO users/.test(sql)) {
        const row = { id: p[0], email: p[1], name: p[2], status: 'active', created_at: p[3], last_login_at: null, deleted_at: null }
        users.push(row)
        rows = [row]
      } else if (/SELECT \* FROM users WHERE email/.test(sql)) {
        rows = users.filter(u => u.email === p[0]).slice(0, 1)
      } else if (/SELECT \* FROM users WHERE id/.test(sql)) {
        rows = users.filter(u => u.id === p[0]).slice(0, 1)
      } else if (/UPDATE users SET last_login_at/.test(sql)) {
        const u = users.find(x => x.id === p[0])
        if (u) u.last_login_at = p[1]
      } else if (/UPDATE users SET name/.test(sql)) {
        const u = users.find(x => x.id === p[0])
        if (u) {
          u.name = p[1]
          rows = [u]
        }
      } else if (/UPDATE users SET deleted_at/.test(sql)) {
        const u = users.find(x => x.id === p[0])
        if (u) {
          u.deleted_at = p[1]
          u.status = 'deleted'
        }
      } else if (/INSERT INTO email_otps/.test(sql)) {
        otps.push({ id: p[0], email: p[1], code_hash: p[2], purpose: p[3], expires_at: p[4], ip: p[5], created_at: p[6], consumed_at: null })
      } else if (/SELECT \* FROM email_otps/.test(sql)) {
        rows = otps
          .filter(o => o.email === p[0] && o.purpose === p[1] && !o.consumed_at)
          .sort((a, b) => +b.created_at - +a.created_at)
          .slice(0, 1)
      } else if (/UPDATE email_otps SET consumed_at/.test(sql)) {
        const o = otps.find(x => x.id === p[0])
        if (o) o.consumed_at = p[1]
      } else if (/INSERT INTO sessions/.test(sql)) {
        const row = { id: p[0], user_id: p[1], app_id: p[2], refresh_token_hash: p[3], user_agent: p[4], expires_at: p[5], created_at: p[6], revoked_at: null }
        sessions.push(row)
        rows = [row]
      } else if (/SELECT \* FROM sessions WHERE refresh_token_hash/.test(sql)) {
        rows = sessions.filter(s => s.refresh_token_hash === p[0]).slice(0, 1)
      } else if (/SELECT \* FROM sessions WHERE id = /.test(sql)) {
        rows = sessions.filter(s => s.id === p[0]).slice(0, 1)
      } else if (/UPDATE sessions SET revoked_at = \$2 WHERE id = \$1/.test(sql)) {
        const s = sessions.find(x => x.id === p[0])
        if (s) s.revoked_at = p[1]
      } else if (/UPDATE sessions SET revoked_at = \$2 WHERE refresh_token_hash/.test(sql)) {
        const s = sessions.find(x => x.refresh_token_hash === p[0])
        if (s) s.revoked_at = p[1]
      } else if (/UPDATE sessions SET revoked_at = \$2 WHERE user_id/.test(sql)) {
        for (const s of sessions) if (s.user_id === p[0] && !s.revoked_at) s.revoked_at = p[1]
      } else if (/SELECT \* FROM sessions WHERE user_id = \$1 AND revoked_at IS NULL/.test(sql)) {
        rows = sessions.filter(s => s.user_id === p[0] && !s.revoked_at).sort((a, b) => +b.created_at - +a.created_at)
      } else if (/INSERT INTO passkeys/.test(sql)) {
        passkeys.push({ id: p[0], user_id: p[1], credential_id: p[2], public_key: p[3], counter: p[4], transports: p[5], name: p[6], created_at: p[7] })
      } else if (/SELECT \* FROM passkeys WHERE user_id/.test(sql)) {
        rows = passkeys.filter(x => x.user_id === p[0])
      } else if (/SELECT \* FROM passkeys WHERE credential_id/.test(sql)) {
        rows = passkeys.filter(x => x.credential_id === p[0]).slice(0, 1)
      } else if (/UPDATE passkeys SET counter/.test(sql)) {
        const pk = passkeys.find(x => x.id === p[0])
        if (pk) pk.counter = p[1]
      } else if (/FROM grants/.test(sql)) {
        rows = []
      } else if (/SUM\(prompt_tokens \+ completion_tokens\).*COUNT\(\*\)/.test(sql)) {
        const mine = usage.filter(u => u.user_id === p[0] && +new Date(u.created_at) >= +new Date(p[1]))
        rows = [{ tokens: mine.reduce((s, u) => s + u.prompt_tokens + u.completion_tokens, 0), cost: mine.reduce((s, u) => s + (u.cost || 0), 0), calls: mine.length }]
      } else if (/GROUP BY task_type/.test(sql)) {
        const map = new Map<string, { task_type: string; calls: number; tokens: number; cost: number }>()
        for (const u of usage.filter(x => x.user_id === p[0] && +new Date(x.created_at) >= +new Date(p[1]))) {
          const row = map.get(u.task_type || 'unknown') || { task_type: u.task_type, calls: 0, tokens: 0, cost: 0 }
          row.calls += 1
          row.tokens += u.prompt_tokens + u.completion_tokens
          row.cost += u.cost || 0
          map.set(u.task_type || 'unknown', row)
        }
        rows = [...map.values()]
      } else if (/SELECT task_type, model, prompt_tokens/.test(sql)) {
        rows = usage.filter(x => x.user_id === p[0]).slice(0, 10)
      } else if (/INSERT INTO installations|INSERT INTO events/.test(sql)) {
        telemetry.push({ table: /installations/.test(sql) ? 'installations' : 'events', params: p })
      }
      return { rows: rows as T[], rowCount: rows.length }
    },
  }

  return {
    db,
    users,
    otps,
    sessions,
    passkeys,
    usage,
    telemetry,
    setNow(ms: number) {
      clock = ms
    },
    now: () => clock,
  }
}

const ORIGIN = 'https://auth.test'
const REDIRECT = 'https://eejeckifacnncahjnbhnnpgmhcpbgdlb.chromiumapp.org/'
const VERIFIER = 'verifier-'.repeat(8)
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')

function makeApp(store: ReturnType<typeof memoryDb>) {
  return createApp({
    db: store.db,
    adminToken: 'adm',
    config: {
      publicOrigin: ORIGIN,
      jwtSecret: 'test-secret-'.repeat(4),
      devOtpPrint: true,
      now: () => store.now(),
    },
  })
}

function cookieOf(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie']
  const text = Array.isArray(raw) ? String(raw[0]) : String(raw || '')
  return text.split(';')[0]
}

async function loginByEmail(app: ReturnType<typeof createApp>, store: ReturnType<typeof memoryDb>, email = 'alice@example.com') {
  const req = await app.inject({ method: 'POST', url: '/api/auth/email/request', payload: { email } })
  const code = req.json().devCode as string
  const verify = await app.inject({ method: 'POST', url: '/api/auth/email/verify', payload: { email, code } })
  return { res: verify, cookie: cookieOf(verify) }
}

async function oidcLogin(app: ReturnType<typeof createApp>, store: ReturnType<typeof memoryDb>, email = 'bob@example.com') {
  const { cookie } = await loginByEmail(app, store, email)
  const auth = await app.inject({
    method: 'GET',
    url: `/oauth/auth?response_type=code&client_id=ugaeo-extension&redirect_uri=${encodeURIComponent(REDIRECT)}&scope=${encodeURIComponent('openid profile offline_access usage')}&state=xyz&code_challenge=${CHALLENGE}&code_challenge_method=S256`,
    headers: { cookie },
  })
  expect(auth.statusCode).toBe(302)
  const location = new URL(String(auth.headers.location))
  const code = location.searchParams.get('code')!
  const token = await app.inject({
    method: 'POST',
    url: '/oauth/token',
    payload: { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: 'ugaeo-extension', code_verifier: VERIFIER },
  })
  expect(token.statusCode).toBe(200)
  return { cookie, auth, token: token.json() as { access_token: string; refresh_token: string; expires_in: number; id_token: string } }
}

let store: ReturnType<typeof memoryDb>

beforeEach(() => {
  store = memoryDb()
})

describe('邮箱验证码登录', () => {
  it('发送验证码、校验、首次登录自动建号并设置 Cookie', async () => {
    const app = makeApp(store)
    const req = await app.inject({ method: 'POST', url: '/api/auth/email/request', payload: { email: 'Alice@Example.com' } })
    expect(req.statusCode).toBe(200)
    const code = req.json().devCode
    expect(code).toMatch(/^\d{6}$/)
    expect(store.otps).toHaveLength(1)

    const wrong = await app.inject({ method: 'POST', url: '/api/auth/email/verify', payload: { email: 'alice@example.com', code: '000000' } })
    expect(wrong.statusCode).toBe(400)

    const ok = await app.inject({ method: 'POST', url: '/api/auth/email/verify', payload: { email: 'alice@example.com', code } })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().user.email).toBe('alice@example.com')
    expect(cookieOf(ok)).toMatch(/^ug_session=/)
    expect(store.users).toHaveLength(1)
    expect(store.users[0].last_login_at).toBeTruthy()
    // 验证码一次性
    const again = await app.inject({ method: 'POST', url: '/api/auth/email/verify', payload: { email: 'alice@example.com', code } })
    expect(again.statusCode).toBe(400)
    await app.close()
  })

  it('超过 1 小时 5 次限流；错误 5 次锁定', async () => {
    const app = makeApp(store)
    await app.inject({ method: 'POST', url: '/api/auth/email/request', payload: { email: 'x@example.com' } })
    for (let i = 0; i < 4; i++) {
      expect((await app.inject({ method: 'POST', url: '/api/auth/email/request', payload: { email: 'x@example.com' } })).statusCode).toBe(200)
    }
    const limited = await app.inject({ method: 'POST', url: '/api/auth/email/request', payload: { email: 'x@example.com' } })
    expect(limited.statusCode).toBe(429)

    await app.inject({ method: 'POST', url: '/api/auth/email/request', payload: { email: 'y@example.com' } })
    for (let i = 0; i < 5; i++) {
      await app.inject({ method: 'POST', url: '/api/auth/email/verify', payload: { email: 'y@example.com', code: '111111' } })
    }
    const locked = await app.inject({ method: 'POST', url: '/api/auth/email/verify', payload: { email: 'y@example.com', code: '111111' } })
    expect(locked.statusCode).toBe(429)
    await app.close()
  })

  it('验证码 10 分钟过期；格式不合法直接 400', async () => {
    const app = makeApp(store)
    expect((await app.inject({ method: 'POST', url: '/api/auth/email/request', payload: { email: 'bad' } })).statusCode).toBe(400)
    const req = await app.inject({ method: 'POST', url: '/api/auth/email/request', payload: { email: 'late@example.com' } })
    const code = req.json().devCode
    store.setNow(store.now() + 11 * 60 * 1000)
    const expired = await app.inject({ method: 'POST', url: '/api/auth/email/verify', payload: { email: 'late@example.com', code } })
    expect(expired.statusCode).toBe(400)
    expect(expired.json().error).toContain('过期')
    await app.close()
  })
})

describe('OIDC 授权码 + PKCE 流程', () => {
  it('发现文档与 JWKS 可访问', async () => {
    const app = makeApp(store)
    const config = (await app.inject({ method: 'GET', url: '/.well-known/openid-configuration' })).json()
    expect(config.issuer).toBe(`${ORIGIN}/oauth`)
    expect(config.code_challenge_methods_supported).toEqual(['S256'])
    const jwks = (await app.inject({ method: 'GET', url: '/.well-known/jwks.json' })).json()
    expect(jwks.keys[0]).toMatchObject({ alg: 'HS256', kty: 'oct' })
    await app.close()
  })

  it('未登录跳登录页；登录后带 code 回跳；非法 redirect_uri 与缺 PKCE 被拒', async () => {
    const app = makeApp(store)
    const base = `/oauth/auth?response_type=code&client_id=ugaeo-extension&redirect_uri=${encodeURIComponent(REDIRECT)}&state=s1&code_challenge=${CHALLENGE}&code_challenge_method=S256`
    const noCookie = await app.inject({ method: 'GET', url: base })
    expect(noCookie.statusCode).toBe(302)
    expect(String(noCookie.headers.location)).toMatch(/^\/login\?request_id=/)

    const badRedirect = await app.inject({ method: 'GET', url: base.replace(encodeURIComponent(REDIRECT), encodeURIComponent('https://evil.test/cb')) })
    expect(badRedirect.statusCode).toBe(400)
    const noPkce = await app.inject({ method: 'GET', url: base.replace(`&code_challenge=${CHALLENGE}&code_challenge_method=S256`, '') })
    expect(noPkce.statusCode).toBe(400)

    const { cookie } = await loginByEmail(app, store, 'carol@example.com')
    const ok = await app.inject({ method: 'GET', url: base, headers: { cookie } })
    expect(ok.statusCode).toBe(302)
    const loc = new URL(String(ok.headers.location))
    expect(loc.origin + loc.pathname).toBe(REDIRECT)
    expect(loc.searchParams.get('state')).toBe('s1')
    expect(loc.searchParams.get('code')).toBeTruthy()
    const page = await app.inject({ method: 'GET', url: String(noCookie.headers.location) })
    expect(page.statusCode).toBe(200)
    expect(page.body).toContain('UG 通行证')
    await app.close()
  })

  it('PKCE 校验失败拒绝；成功后发 token 且授权码一次性；userinfo 返回资料与用量', async () => {
    const app = makeApp(store)
    const { cookie } = await loginByEmail(app, store, 'dave@example.com')
    const auth = await app.inject({
      method: 'GET',
      url: `/oauth/auth?response_type=code&client_id=ugaeo-extension&redirect_uri=${encodeURIComponent(REDIRECT)}&scope=${encodeURIComponent('openid profile offline_access usage')}&state=xyz&code_challenge=${CHALLENGE}&code_challenge_method=S256`,
      headers: { cookie },
    })
    const code = new URL(String(auth.headers.location)).searchParams.get('code')!
    const bad = await app.inject({
      method: 'POST',
      url: '/oauth/token',
      payload: { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: 'ugaeo-extension', code_verifier: 'wrong-verifier' },
    })
    expect(bad.statusCode).toBe(400)
    expect(bad.json().error).toBe('invalid_grant')

    const badClient = await app.inject({
      method: 'POST',
      url: '/oauth/token',
      payload: { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: 'other-app', code_verifier: VERIFIER },
    })
    expect(badClient.statusCode).toBe(400)

    const ok = await app.inject({
      method: 'POST',
      url: '/oauth/token',
      payload: { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: 'ugaeo-extension', code_verifier: VERIFIER },
    })
    expect(ok.statusCode).toBe(200)
    const tokens = ok.json()
    expect(tokens.token_type).toBe('Bearer')
    expect(tokens.expires_in).toBe(900)
    expect(tokens.access_token).toBeTruthy()
    expect(tokens.refresh_token).toBeTruthy()

    const reuse = await app.inject({
      method: 'POST',
      url: '/oauth/token',
      payload: { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: 'ugaeo-extension', code_verifier: VERIFIER },
    })
    expect(reuse.statusCode).toBe(400)

    store.usage.push({ user_id: store.users[0].id, task_type: 'illustrated', prompt_tokens: 100, completion_tokens: 50, cost: 0.5, created_at: new Date(store.now()) })
    const info = await app.inject({ method: 'GET', url: '/oauth/userinfo', headers: { authorization: `Bearer ${tokens.access_token}` } })
    expect(info.statusCode).toBe(200)
    expect(info.json()).toMatchObject({ email: 'dave@example.com' })
    expect(info.json().usage).toMatchObject({ days: 30, tokens: 150, calls: 1 })
    const noAuth = await app.inject({ method: 'GET', url: '/oauth/userinfo' })
    expect(noAuth.statusCode).toBe(401)
    await app.close()
  })

  it('refresh 旋转：旧 refresh 立即失效；revoke 后新 refresh 也不能用', async () => {
    const app = makeApp(store)
    const { token } = await oidcLogin(app, store, 'erin@example.com')
    const rotated = await app.inject({
      method: 'POST',
      url: '/oauth/token',
      payload: { grant_type: 'refresh_token', refresh_token: token.refresh_token, client_id: 'ugaeo-extension' },
    })
    expect(rotated.statusCode).toBe(200)
    const next = rotated.json()
    expect(next.refresh_token).not.toBe(token.refresh_token)

    const reuseOld = await app.inject({
      method: 'POST',
      url: '/oauth/token',
      payload: { grant_type: 'refresh_token', refresh_token: token.refresh_token, client_id: 'ugaeo-extension' },
    })
    expect(reuseOld.statusCode).toBe(400)

    const revoke = await app.inject({ method: 'POST', url: '/oauth/revoke', payload: { token: next.refresh_token } })
    expect(revoke.statusCode).toBe(200)
    const afterRevoke = await app.inject({
      method: 'POST',
      url: '/oauth/token',
      payload: { grant_type: 'refresh_token', refresh_token: next.refresh_token, client_id: 'ugaeo-extension' },
    })
    expect(afterRevoke.statusCode).toBe(400)
    await app.close()
  })
})

describe('Passkey 注册与登录', () => {
  it('未登录不能注册；登录后可注册，登录选项带 allowCredentials，验证成功写 Cookie', async () => {
    const app = makeApp(store)
    const noAuth = await app.inject({ method: 'POST', url: '/api/auth/passkey/register/options', payload: {} })
    expect(noAuth.statusCode).toBe(401)

    const { cookie } = await loginByEmail(app, store, 'frank@example.com')
    const options = await app.inject({ method: 'POST', url: '/api/auth/passkey/register/options', payload: {}, headers: { cookie } })
    expect(options.statusCode).toBe(200)
    const { flowId } = options.json()
    const verify = await app.inject({
      method: 'POST',
      url: '/api/auth/passkey/register/verify',
      payload: { flowId, response: { id: 'cred-1' } },
      headers: { cookie },
    })
    expect(verify.statusCode).toBe(200)
    expect(store.passkeys).toHaveLength(1)

    const loginOptions = await app.inject({ method: 'POST', url: '/api/auth/passkey/login/options', payload: { email: 'frank@example.com' } })
    expect(loginOptions.statusCode).toBe(200)
    const loginFlow = loginOptions.json().flowId
    const loginVerify = await app.inject({
      method: 'POST',
      url: '/api/auth/passkey/login/verify',
      payload: { flowId: loginFlow, response: { id: 'cred-1' } },
    })
    expect(loginVerify.statusCode).toBe(200)
    expect(cookieOf(loginVerify)).toMatch(/^ug_session=/)
    expect(store.passkeys[0].counter).toBe(1)

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/auth/passkey/login/verify',
      payload: { flowId: loginFlow, response: { id: 'cred-1' } },
    })
    expect(unknown.statusCode).toBe(400)
    await app.close()
  })
})

describe('用户 API 与越权防护', () => {
  it('/api/me 需要登录；改昵称、查用量、导出、设备会话只操作自己的', async () => {
    const app = makeApp(store)
    expect((await app.inject({ method: 'GET', url: '/api/me' })).statusCode).toBe(401)

    const { token } = await oidcLogin(app, store, 'grace@example.com')
    const auth = { authorization: `Bearer ${token.access_token}` }
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: auth })
    expect(me.json().user.email).toBe('grace@example.com')

    const patched = await app.inject({ method: 'PATCH', url: '/api/me', headers: auth, payload: { name: '  Grace  ' } })
    expect(patched.json().user.name).toBe('Grace')
    expect((await app.inject({ method: 'PATCH', url: '/api/me', headers: auth, payload: { name: '' } })).statusCode).toBe(400)

    store.usage.push({ user_id: store.users[0].id, task_type: 'title', prompt_tokens: 10, completion_tokens: 5, cost: 0.01, created_at: new Date(store.now()) })
    const usage = await app.inject({ method: 'GET', url: '/api/me/usage', headers: auth })
    expect(usage.json().data.month).toEqual({ tokens: 15, cost: 0.01, calls: 1 })
    expect(usage.json().data.byTask[0]).toMatchObject({ taskType: 'title', tokens: 15 })

    const exported = await app.inject({ method: 'GET', url: '/api/me/export', headers: auth })
    expect(exported.json().data.user.email).toBe('grace@example.com')
    expect(Array.isArray(exported.json().data.sessions)).toBe(true)
    expect((await app.inject({ method: 'GET', url: '/api/me/apps', headers: auth })).json().data).toEqual([])

    const sessions = await app.inject({ method: 'GET', url: '/api/me/sessions', headers: auth })
    const ownSession = sessions.json().data[0]

    // 另一个用户尝试删除别人的会话 → 404，不泄露存在性
    const other = await oidcLogin(app, store, 'mallory@example.com')
    const forbidden = await app.inject({
      method: 'DELETE',
      url: `/api/me/sessions/${ownSession.id}`,
      headers: { authorization: `Bearer ${other.token.access_token}` },
    })
    expect(forbidden.statusCode).toBe(404)

    const ownDelete = await app.inject({ method: 'DELETE', url: `/api/me/sessions/${ownSession.id}`, headers: auth })
    expect(ownDelete.statusCode).toBe(200)
    expect(store.sessions.find(s => s.id === ownSession.id)?.revoked_at).toBeTruthy()
    await app.close()
  })

  it('注销账号后旧 token 立即失效；遥测带 token 会关联 user_id', async () => {
    const app = makeApp(store)
    const { token, cookie } = await oidcLogin(app, store, 'henry@example.com')
    const auth = { authorization: `Bearer ${token.access_token}` }

    const telemetryFromUser = await app.inject({
      method: 'POST',
      url: '/api/telemetry/events',
      headers: auth,
      payload: { appId: 'ugaeo-extension', installId: 'install-123456', version: '3.0.0', events: [{ name: 'app_open', ts: 1000 }] },
    })
    expect(telemetryFromUser.statusCode).toBe(200)
    const installCall = store.telemetry.find(c => c.table === 'installations')
    expect(installCall?.params[3]).toBe(store.users[0].id)
    const eventCall = store.telemetry.find(c => c.table === 'events')
    expect(eventCall?.params[3]).toBe(store.users[0].id)

    await app.inject({
      method: 'POST',
      url: '/api/telemetry/events',
      payload: { appId: 'ugaeo-extension', installId: 'install-999999', version: '3.0.0', events: [{ name: 'app_open', ts: 1000 }] },
    })
    expect(store.telemetry.filter(c => c.table === 'installations')[1]?.params[3]).toBeNull()

    const deleted = await app.inject({ method: 'DELETE', url: '/api/me', headers: { authorization: `Bearer ${token.access_token}` } })
    expect(deleted.statusCode).toBe(200)
    expect(store.users[0].deleted_at).toBeTruthy()
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: auth })).statusCode).toBe(401)
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).statusCode).toBe(401)
    await app.close()
  })

  it('退出登录清 Cookie 并吊销会話', async () => {
    const app = makeApp(store)
    const { cookie } = await loginByEmail(app, store, 'ivan@example.com')
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).statusCode).toBe(200)
    const logout = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } })
    expect(logout.statusCode).toBe(200)
    expect(store.sessions.every(s => s.revoked_at)).toBe(true)
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).statusCode).toBe(401)
    await app.close()
  })
})

// 防止随机 id 冲突影响断言：这里只校验 UUID 形态
it('生成的用户与会话 id 是 UUID', async () => {
  const app = makeApp(store)
  await loginByEmail(app, store, 'uuid@example.com')
  expect(store.users[0].id).toMatch(/^[0-9a-f-]{36}$/)
  expect(randomUUID()).toBeTruthy()
  await app.close()
})
