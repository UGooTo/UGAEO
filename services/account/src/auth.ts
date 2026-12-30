/**
 * 认证服务（M7）：邮箱验证码 + Passkey + OIDC（授权码 + PKCE + 刷新旋转）
 *
 * 设计取舍：
 * - 只做「轻」：不实现完整 OIDC Provider 规范，只覆盖 SPA / 扩展需要的授权码 + PKCE 流程；
 * - 授权码与 WebAuthn challenge 存内存（单实例容器），10 分钟过期，重启即失效；
 * - 会话 refresh token 只存 sha256 哈希，Cookie 与 refresh_token 用同一不透明串；
 * - 所有账号错误返回统一文案，不泄露邮箱是否注册。
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import type { AccountConfig } from './config'
import type { Db } from './db'
import * as store from './store'
import type { SessionRow, UserRow } from './store'
import {
  base64url,
  generateOtpCode,
  hashOtp,
  newId,
  randomToken,
  sha256Hex,
  signJwt,
  verifyJwt,
  verifyPkceS256,
} from './crypto'

const ACCESS_TTL_SEC = 900
const REFRESH_TTL_MS = 30 * 86400 * 1000
const CODE_TTL_MS = 10 * 60 * 1000
const OTP_TTL_MS = 10 * 60 * 1000
const OTP_WINDOW_MS = 3600 * 1000
const COOKIE_NAME = 'ug_session'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const OTP_EMAIL_LIMIT = 5
const OTP_IP_LIMIT = 20
const OTP_VERIFY_LIMIT = 5

interface AuthRequest {
  id: string
  clientId: string
  redirectUri: string
  scopes: string[]
  state?: string
  codeChallenge: string
  expiresAt: number
}

interface AuthCode {
  code: string
  clientId: string
  redirectUri: string
  userId: string
  scopes: string[]
  codeChallenge: string
  expiresAt: number
  used: boolean
}

interface ChallengeRecord {
  flowId: string
  kind: 'register' | 'login'
  challenge: string
  userId?: string
  email?: string
  expiresAt: number
}

export interface AuthService {
  register(app: FastifyInstance): void
  resolveUser(request: FastifyRequest): Promise<UserRow | null>
  resolveCookieUser(request: FastifyRequest): Promise<UserRow | null>
  publicUser(user: UserRow): { id: string; email: string; name: string | null; createdAt: unknown }
}

function toMs(value: Date | string | number | null | undefined): number {
  if (!value) return 0
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  return new Date(value).getTime()
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    const key = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (key) out[key] = decodeURIComponent(value)
  }
  return out
}

function cookieHeader(token: string, config: AccountConfig, clear = false): string {
  const secure = config.publicOrigin.startsWith('https://') ? '; Secure' : ''
  if (clear) return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(REFRESH_TTL_MS / 1000)}${secure}`
}

function jsonError(reply: FastifyReply, code: number, error: string, extra: Record<string, unknown> = {}) {
  return reply.code(code).send({ ok: false, error, ...extra })
}

function rpIdOf(publicOrigin: string): string {
  try {
    return new URL(publicOrigin).hostname
  } catch {
    return 'localhost'
  }
}

export function createAuthService(db: Db, config: AccountConfig): AuthService {
  const now = () => (config.now ? config.now() : Date.now())
  const authRequests = new Map<string, AuthRequest>()
  const codes = new Map<string, AuthCode>()
  const challenges = new Map<string, ChallengeRecord>()
  const otpEmailHits = new Map<string, number[]>()
  const otpIpHits = new Map<string, number[]>()
  const otpVerifyFails = new Map<string, number>()

  function sweep() {
    const t = now()
    for (const [key, value] of authRequests) if (value.expiresAt < t) authRequests.delete(key)
    for (const [key, value] of codes) if (value.expiresAt < t) codes.delete(key)
    for (const [key, value] of challenges) if (value.expiresAt < t) challenges.delete(key)
  }

  function publicUser(user: UserRow) {
    return { id: user.id, email: user.email, name: user.name, createdAt: user.created_at }
  }

  async function findApp(clientId: string) {
    return config.apps.find(app => app.id === clientId) || null
  }

  function accessTokenFor(user: UserRow, appId: string, scopes: string[]): string {
    const issuedAt = Math.floor(now() / 1000)
    return signJwt(
      {
        iss: `${config.publicOrigin}/oauth`,
        sub: user.id,
        aud: appId,
        email: user.email,
        name: user.name || undefined,
        scope: scopes.join(' '),
        iat: issuedAt,
        exp: issuedAt + ACCESS_TTL_SEC,
        typ: 'access',
      },
      config.jwtSecret
    )
  }

  async function createSession(user: UserRow, appId: string, userAgent: string | null): Promise<{ token: string; session: SessionRow }> {
    const token = randomToken(32)
    const t = now()
    const session = await store.insertSession(db, {
      id: newId(),
      userId: user.id,
      appId,
      tokenHash: sha256Hex(token),
      userAgent,
      expiresAt: new Date(t + REFRESH_TTL_MS),
      createdAt: new Date(t),
    })
    return { token, session }
  }

  async function resolveCookieUser(request: FastifyRequest): Promise<UserRow | null> {
    const cookies = parseCookies(String(request.headers.cookie || ''))
    const token = cookies[COOKIE_NAME]
    if (!token) return null
    const session = await store.findSessionByHash(db, sha256Hex(token))
    if (!session || session.revoked_at) return null
    if (toMs(session.expires_at) <= now()) return null
    const user = await store.findUserById(db, session.user_id)
    if (!user || user.deleted_at) return null
    return user
  }

  async function resolveUser(request: FastifyRequest): Promise<UserRow | null> {
    const header = String(request.headers.authorization || '')
    if (/^Bearer\s+/i.test(header)) {
      const token = header.replace(/^Bearer\s+/i, '').trim()
      const payload = verifyJwt(token, config.jwtSecret, now())
      if (!payload?.sub) return null
      const user = await store.findUserById(db, payload.sub)
      if (!user || user.deleted_at) return null
      return user
    }
    return resolveCookieUser(request)
  }

  async function issueAuthCode(request: AuthRequest, user: UserRow): Promise<string> {
    const code = randomToken(24)
    codes.set(code, {
      code,
      clientId: request.clientId,
      redirectUri: request.redirectUri,
      userId: user.id,
      scopes: request.scopes,
      codeChallenge: request.codeChallenge,
      expiresAt: now() + CODE_TTL_MS,
      used: false,
    })
    return code
  }

  function redirectWithCode(reply: FastifyReply, request: AuthRequest, code: string) {
    const url = new URL(request.redirectUri)
    url.searchParams.set('code', code)
    if (request.state) url.searchParams.set('state', request.state)
    return reply.code(302).header('location', url.toString()).send('')
  }

  function renderLoginPage(requestId: string): string {
    const safeId = requestId.replace(/[^a-zA-Z0-9_-]/g, '')
    return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>登录 UG 通行证</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#f6f7f9;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:28px;width:340px;box-shadow:0 10px 30px rgba(0,0,0,.06)}
h1{font-size:18px;margin:0 0 6px}p.sub{font-size:12px;color:#6b7280;margin:0 0 18px;line-height:1.6}
label{display:block;font-size:12px;color:#374151;margin:12px 0 4px}
input{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid #d1d5db;border-radius:8px;font-size:13px}
button{width:100%;margin-top:12px;padding:10px;border:0;border-radius:8px;background:#059669;color:#fff;font-size:13px;font-weight:600;cursor:pointer}
button.secondary{background:#f3f4f6;color:#111827;border:1px solid #e5e7eb}
button:disabled{opacity:.5;cursor:not-allowed}
.msg{font-size:12px;margin-top:12px;line-height:1.6}.msg.ok{color:#047857}.msg.err{color:#b91c1c}.msg.dev{color:#6b7280;word-break:break-all}
.hint{font-size:11px;color:#9ca3af;margin-top:16px;line-height:1.6}
</style></head><body>
<div class="card">
  <h1>UG 通行证</h1>
  <p class="sub">一个账号通行鱼骨全部应用。首次登录会自动创建账号。</p>
  <label for="email">邮箱</label>
  <input id="email" type="email" placeholder="you@example.com" autocomplete="email"/>
  <button id="send">发送邮箱验证码</button>
  <label for="code">验证码</label>
  <input id="code" inputmode="numeric" maxlength="6" placeholder="6 位数字"/>
  <button id="verify">验证并登录</button>
  <button id="passkey" class="secondary">用 Passkey 登录</button>
  <div id="msg" class="msg"></div>
  <p class="hint">登录即表示同意仅将邮箱与昵称用于账号识别；扩展的本地数据仍保存在你本机浏览器。</p>
</div>
<script>
const REQUEST_ID=${JSON.stringify(safeId)};
const $=id=>document.getElementById(id);
const msg=(text,cls)=>{const el=$('msg');el.textContent=text;el.className='msg '+(cls||'')};
async function post(url,body){const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})});let data={};try{data=await res.json()}catch(e){}return {ok:res.ok,data,status:res.status}}
$('send').onclick=async()=>{const email=$('email').value.trim();if(!email)return msg('请填写邮箱','err');$('send').disabled=true;try{const r=await post('/api/auth/email/request',{email});if(!r.ok)return msg(r.data.error||'发送失败','err');msg(r.data.devCode?'开发环境验证码：'+r.data.devCode:'验证码已发送，10 分钟内有效',r.data.devCode?'dev':'ok')}finally{$('send').disabled=false}};
$('verify').onclick=async()=>{const email=$('email').value.trim(),code=$('code').value.trim();if(!email||!code)return msg('请填写邮箱与验证码','err');const r=await post('/api/auth/email/verify',{email,code,request_id:REQUEST_ID});if(!r.ok)return msg(r.data.error||'验证失败','err');msg('登录成功，正在跳转…','ok');location.href=r.data.redirect||('/oauth/auth/continue?request_id='+encodeURIComponent(REQUEST_ID))};
function b64urlToBuf(value){const pad='='.repeat((4-value.length%4)%4);const bin=atob((value+pad).replace(/-/g,'+').replace(/_/g,'/'));const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out.buffer}
function bufToB64url(buf){const bytes=new Uint8Array(buf);let bin='';for(let i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i]);return btoa(bin).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'')}
$('passkey').onclick=async()=>{const email=$('email').value.trim();const opt=await post('/api/auth/passkey/login/options',{email:email||undefined});if(!opt.ok)return msg(opt.data.error||'无法开始 Passkey 登录','err');const pk=opt.data.options;pk.challenge=b64urlToBuf(pk.challenge);(pk.allowCredentials||[]).forEach(c=>c.id=b64urlToBuf(c.id));try{const cred=await navigator.credentials.get({publicKey:pk});const payload={id:cred.id,rawId:bufToB64url(cred.rawId),type:cred.type,response:{clientDataJSON:bufToB64url(cred.response.clientDataJSON),authenticatorData:bufToB64url(cred.response.authenticatorData),signature:bufToB64url(cred.response.signature),userHandle:cred.response.userHandle?bufToB64url(cred.response.userHandle):undefined}};const r=await post('/api/auth/passkey/login/verify',{flowId:opt.data.flowId,response:payload,request_id:REQUEST_ID});if(!r.ok)return msg(r.data.error||'Passkey 登录失败','err');location.href=r.data.redirect||('/oauth/auth/continue?request_id='+encodeURIComponent(REQUEST_ID))}catch(e){msg('Passkey 登录已取消或不受支持','err')}};
document.getElementById('code').addEventListener('keydown',e=>{if(e.key==='Enter')$('verify').click()});
</script>
</body></html>`
  }

  function checkOtpRate(email: string, ip: string): string | null {
    const t = now()
    const prune = (list: number[] | undefined) => (list || []).filter(ts => t - ts < OTP_WINDOW_MS)
    const emailHits = prune(otpEmailHits.get(email))
    if (emailHits.length >= OTP_EMAIL_LIMIT) return '验证码发送过于频繁，请 1 小时后再试'
    const ipHits = prune(otpIpHits.get(ip))
    if (ipHits.length >= OTP_IP_LIMIT) return '当前网络请求过于频繁，请稍后再试'
    emailHits.push(t)
    ipHits.push(t)
    otpEmailHits.set(email, emailHits)
    otpIpHits.set(ip, ipHits)
    return null
  }

  return {
    resolveUser,
    resolveCookieUser,
    publicUser,

    register(app: FastifyInstance): void {
      // ---------- OIDC 发现与公钥 ----------
      app.get('/.well-known/openid-configuration', async () => ({
        issuer: `${config.publicOrigin}/oauth`,
        authorization_endpoint: `${config.publicOrigin}/oauth/auth`,
        token_endpoint: `${config.publicOrigin}/oauth/token`,
        userinfo_endpoint: `${config.publicOrigin}/oauth/userinfo`,
        jwks_uri: `${config.publicOrigin}/.well-known/jwks.json`,
        revocation_endpoint: `${config.publicOrigin}/oauth/revoke`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['HS256'],
        scopes_supported: ['openid', 'profile', 'offline_access', 'usage'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
      }))

      app.get('/.well-known/jwks.json', async () => ({
        keys: [
          {
            kty: 'oct',
            kid: 'ugaeo-hs256',
            alg: 'HS256',
            use: 'sig',
            k: base64url(Buffer.from(config.jwtSecret)),
          },
        ],
      }))

      // ---------- 授权端点 ----------
      app.get('/oauth/auth', async (request, reply) => {
        sweep()
        const query = (request.query || {}) as Record<string, string | undefined>
        if (query.response_type !== 'code') return jsonError(reply, 400, '仅支持 response_type=code')
        const clientId = query.client_id || ''
        const app = await findApp(clientId)
        if (!app) return jsonError(reply, 400, '未知的 client_id')
        const redirectUri = query.redirect_uri || ''
        if (!app.redirectUris.includes(redirectUri)) return jsonError(reply, 400, 'redirect_uri 未注册')
        const scopes = (query.scope || 'openid').split(/\s+/).filter(Boolean)
        if (!scopes.includes('openid')) return jsonError(reply, 400, 'scope 必须包含 openid')
        if (scopes.some(scope => !app.scopes.includes(scope))) return jsonError(reply, 400, 'scope 超出应用允许范围')
        if (!query.code_challenge || query.code_challenge_method !== 'S256') {
          return jsonError(reply, 400, '必须使用 PKCE（code_challenge_method=S256）')
        }
        const authRequest: AuthRequest = {
          id: randomToken(12),
          clientId,
          redirectUri,
          scopes,
          ...(query.state ? { state: query.state } : {}),
          codeChallenge: query.code_challenge,
          expiresAt: now() + 10 * 60 * 1000,
        }
        authRequests.set(authRequest.id, authRequest)
        const user = await resolveCookieUser(request)
        if (user) {
          const code = await issueAuthCode(authRequest, user)
          return redirectWithCode(reply, authRequest, code)
        }
        if (query.prompt === 'none') return jsonError(reply, 400, 'login_required')
        return reply.code(302).header('location', `/login?request_id=${encodeURIComponent(authRequest.id)}`).send('')
      })

      app.get('/login', async (request, reply) => {
        const query = (request.query || {}) as { request_id?: string }
        const requestId = query.request_id || ''
        if (!authRequests.has(requestId)) return reply.code(400).type('text/html; charset=utf-8').send('<p>登录请求已过期，请回到应用重新发起登录。</p>')
        return reply.type('text/html; charset=utf-8').send(renderLoginPage(requestId))
      })

      app.get('/oauth/auth/continue', async (request, reply) => {
        sweep()
        const requestId = String((request.query as { request_id?: string })?.request_id || '')
        const authRequest = authRequests.get(requestId)
        if (!authRequest) return jsonError(reply, 400, '登录请求已过期，请重新发起登录')
        const user = await resolveCookieUser(request)
        if (!user) return reply.code(302).header('location', `/login?request_id=${encodeURIComponent(requestId)}`).send('')
        authRequests.delete(requestId)
        const code = await issueAuthCode(authRequest, user)
        return redirectWithCode(reply, authRequest, code)
      })

      // ---------- 邮箱验证码 ----------
      app.post('/api/auth/email/request', async (request, reply) => {
        const body = (request.body || {}) as { email?: string }
        const email = String(body.email || '').trim().toLowerCase()
        if (!EMAIL_RE.test(email)) return jsonError(reply, 400, '邮箱格式不正确')
        const ip = String(request.ip || request.socket?.remoteAddress || 'unknown')
        const limited = checkOtpRate(email, ip)
        if (limited) return jsonError(reply, 429, limited)
        const code = generateOtpCode()
        const t = now()
        await store.insertOtp(db, {
          id: newId(),
          email,
          codeHash: hashOtp(email, code, config.jwtSecret),
          purpose: 'login',
          expiresAt: new Date(t + OTP_TTL_MS),
          ip,
          createdAt: new Date(t),
        })
        if (config.mailer && !config.devOtpPrint) {
          try {
            await config.mailer(email, code)
          } catch {
            return jsonError(reply, 502, '验证码邮件发送失败，请稍后重试')
          }
        } else if (config.devOtpPrint) {
          console.log(`[account] dev OTP for ${email}: ${code}`)
        } else {
          return jsonError(reply, 503, '邮件服务未配置，请联系管理员')
        }
        return { ok: true, ...(config.devOtpPrint ? { devCode: code } : {}) }
      })

      app.post('/api/auth/email/verify', async (request, reply) => {
        const body = (request.body || {}) as { email?: string; code?: string; name?: string; request_id?: string }
        const email = String(body.email || '').trim().toLowerCase()
        const code = String(body.code || '').trim()
        if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) return jsonError(reply, 400, '邮箱或验证码格式不正确')
        const otp = await store.findLatestOtp(db, email, 'login')
        const t = now()
        if (!otp) return jsonError(reply, 400, '验证码无效，请重新获取')
        const failKey = otp.id
        if ((otpVerifyFails.get(failKey) || 0) >= OTP_VERIFY_LIMIT) {
          return jsonError(reply, 429, '验证码错误次数过多，请重新获取')
        }
        if (toMs(otp.expires_at) <= t) return jsonError(reply, 400, '验证码已过期，请重新获取')
        if (otp.code_hash !== hashOtp(email, code, config.jwtSecret)) {
          otpVerifyFails.set(failKey, (otpVerifyFails.get(failKey) || 0) + 1)
          return jsonError(reply, 400, '验证码不正确')
        }
        await store.consumeOtp(db, otp.id, new Date(t))
        otpVerifyFails.delete(failKey)

        let user = await store.findUserByEmail(db, email)
        if (!user) {
          const name = String(body.name || '').trim().slice(0, 60) || null
          try {
            user = await store.createUser(db, newId(), email, name, new Date(t))
          } catch {
            user = await store.findUserByEmail(db, email)
          }
        }
        if (!user || user.deleted_at) return jsonError(reply, 403, '账号不可用')
        await store.touchLogin(db, user.id, new Date(t))
        const { token } = await createSession(user, 'web', String(request.headers['user-agent'] || '').slice(0, 200) || null)
        reply.header('set-cookie', cookieHeader(token, config))
        const requestId = String(body.request_id || '')
        const redirect = requestId && authRequests.has(requestId)
          ? `/oauth/auth/continue?request_id=${encodeURIComponent(requestId)}`
          : '/'
        return { ok: true, user: publicUser(user), redirect }
      })

      app.post('/api/auth/logout', async (request, reply) => {
        const cookies = parseCookies(String(request.headers.cookie || ''))
        if (cookies[COOKIE_NAME]) await store.revokeSessionByHash(db, sha256Hex(cookies[COOKIE_NAME]), new Date(now()))
        reply.header('set-cookie', cookieHeader('', config, true))
        return { ok: true }
      })

      // ---------- Passkey ----------
      const rpID = rpIdOf(config.publicOrigin)

      app.post('/api/auth/passkey/login/options', async (request, reply) => {
        sweep()
        const body = (request.body || {}) as { email?: string }
        const email = String(body.email || '').trim().toLowerCase()
        let allowCredentials: Array<{ id: string; transports?: string[] }> | undefined
        if (email) {
          const user = await store.findUserByEmail(db, email)
          if (user) {
            const passkeys = await store.listPasskeysByUser(db, user.id)
            allowCredentials = passkeys.map(pk => ({
              id: pk.credential_id,
              transports: Array.isArray(pk.transports) ? (pk.transports as string[]) : undefined,
            }))
          }
        }
        const options = await generateAuthenticationOptions({
          rpID,
          allowCredentials,
          userVerification: 'preferred',
        })
        const flowId = randomToken(12)
        challenges.set(flowId, { flowId, kind: 'login', challenge: options.challenge, ...(email ? { email } : {}), expiresAt: now() + CODE_TTL_MS })
        return { ok: true, flowId, options }
      })

      app.post('/api/auth/passkey/login/verify', async (request, reply) => {
        sweep()
        const body = (request.body || {}) as { flowId?: string; response?: { id?: string; [k: string]: unknown }; request_id?: string }
        const record = body.flowId ? challenges.get(body.flowId) : null
        if (!record || record.kind !== 'login') return jsonError(reply, 400, '登录请求已过期，请重试')
        const credentialId = String(body.response?.id || '')
        const passkey = credentialId ? await store.findPasskeyByCredentialId(db, credentialId) : null
        if (!passkey) return jsonError(reply, 400, 'Passkey 未注册或已失效')
        let verification: { verified: boolean; authenticationInfo?: { newCounter?: number } }
        try {
          verification = (await verifyAuthenticationResponse({
            response: body.response as never,
            expectedChallenge: record.challenge,
            expectedOrigin: config.publicOrigin,
            expectedRPID: rpID,
            credential: {
              id: passkey.credential_id,
              publicKey: new Uint8Array(passkey.public_key),
              counter: Number(passkey.counter || 0),
              transports: Array.isArray(passkey.transports) ? (passkey.transports as never) : undefined,
            },
          })) as unknown as { verified: boolean; authenticationInfo?: { newCounter?: number } }
        } catch {
          return jsonError(reply, 400, 'Passkey 校验失败')
        }
        if (!verification.verified) return jsonError(reply, 400, 'Passkey 校验失败')
        challenges.delete(record.flowId)
        await store.updatePasskeyCounter(db, passkey.id, verification.authenticationInfo?.newCounter ?? Number(passkey.counter || 0))
        const user = await store.findUserById(db, passkey.user_id)
        if (!user || user.deleted_at) return jsonError(reply, 403, '账号不可用')
        const t = now()
        await store.touchLogin(db, user.id, new Date(t))
        const { token } = await createSession(user, 'web', String(request.headers['user-agent'] || '').slice(0, 200) || null)
        reply.header('set-cookie', cookieHeader(token, config))
        const requestId = String(body.request_id || '')
        const redirect = requestId && authRequests.has(requestId)
          ? `/oauth/auth/continue?request_id=${encodeURIComponent(requestId)}`
          : '/'
        return { ok: true, user: publicUser(user), redirect }
      })

      app.post('/api/auth/passkey/register/options', async (request, reply) => {
        sweep()
        const user = await resolveCookieUser(request)
        if (!user) return jsonError(reply, 401, '请先登录')
        const existing = await store.listPasskeysByUser(db, user.id)
        const options = await generateRegistrationOptions({
          rpName: config.rpName || 'UG 通行证',
          rpID,
          userName: user.email,
          userID: new TextEncoder().encode(user.id),
          attestationType: 'none',
          excludeCredentials: existing.map(pk => ({
            id: pk.credential_id,
            transports: Array.isArray(pk.transports) ? (pk.transports as never) : undefined,
          })),
          authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
        })
        const flowId = randomToken(12)
        challenges.set(flowId, { flowId, kind: 'register', challenge: options.challenge, userId: user.id, expiresAt: now() + CODE_TTL_MS })
        return { ok: true, flowId, options }
      })

      app.post('/api/auth/passkey/register/verify', async (request, reply) => {
        sweep()
        const user = await resolveCookieUser(request)
        if (!user) return jsonError(reply, 401, '请先登录')
        const body = (request.body || {}) as { flowId?: string; response?: unknown; name?: string }
        const record = body.flowId ? challenges.get(body.flowId) : null
        if (!record || record.kind !== 'register' || record.userId !== user.id) {
          return jsonError(reply, 400, '注册请求已过期，请重试')
        }
        let verification: {
          verified: boolean
          registrationInfo?: {
            credential?: { id: string; publicKey: Uint8Array; counter: number; transports?: string[] }
            // 兼容旧版返回结构
            credentialID?: string
            credentialPublicKey?: Uint8Array
            counter?: number
          }
        }
        try {
          verification = (await verifyRegistrationResponse({
            response: body.response as never,
            expectedChallenge: record.challenge,
            expectedOrigin: config.publicOrigin,
            expectedRPID: rpID,
          })) as unknown as typeof verification
        } catch {
          return jsonError(reply, 400, 'Passkey 注册校验失败')
        }
        if (!verification.verified || !verification.registrationInfo) {
          return jsonError(reply, 400, 'Passkey 注册校验失败')
        }
        const info = verification.registrationInfo
        const cred = info.credential
        const credentialId = cred?.id || info.credentialID || ''
        const publicKey = cred?.publicKey || info.credentialPublicKey
        if (!credentialId || !publicKey) return jsonError(reply, 400, 'Passkey 数据不完整')
        challenges.delete(record.flowId)
        await store.insertPasskey(db, {
          id: newId(),
          userId: user.id,
          credentialId,
          publicKey: Buffer.from(publicKey),
          counter: cred?.counter ?? info.counter ?? 0,
          transports: cred?.transports || [],
          name: String(body.name || '通行密钥').slice(0, 40),
          createdAt: new Date(now()),
        })
        return { ok: true }
      })

      // ---------- OIDC Token / UserInfo / Revoke ----------
      app.post('/oauth/token', async (request, reply) => {
        sweep()
        const body = (request.body || {}) as Record<string, string | undefined>
        const grantType = body.grant_type
        if (grantType === 'authorization_code') {
          const code = body.code || ''
          const record = codes.get(code)
          if (!record || record.used || record.expiresAt < now()) return jsonError(reply, 400, 'invalid_grant')
          if (body.client_id !== record.clientId) return jsonError(reply, 400, 'invalid_client')
          if (body.redirect_uri !== record.redirectUri) return jsonError(reply, 400, 'invalid_grant')
          if (!verifyPkceS256(body.code_verifier || '', record.codeChallenge)) return jsonError(reply, 400, 'invalid_grant')
          record.used = true
          const user = await store.findUserById(db, record.userId)
          if (!user || user.deleted_at) return jsonError(reply, 400, 'invalid_grant')
          const { token: refreshToken } = await createSession(
            user,
            record.clientId,
            String(request.headers['user-agent'] || '').slice(0, 200) || null
          )
          const accessToken = accessTokenFor(user, record.clientId, record.scopes)
          return {
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: ACCESS_TTL_SEC,
            refresh_token: refreshToken,
            id_token: accessToken,
            scope: record.scopes.join(' '),
          }
        }
        if (grantType === 'refresh_token') {
          const refreshToken = body.refresh_token || ''
          const session = refreshToken ? await store.findSessionByHash(db, sha256Hex(refreshToken)) : null
          const t = now()
          if (!session || session.revoked_at || toMs(session.expires_at) <= t) return jsonError(reply, 400, 'invalid_grant')
          if (body.client_id && body.client_id !== session.app_id) return jsonError(reply, 400, 'invalid_grant')
          const user = await store.findUserById(db, session.user_id)
          if (!user || user.deleted_at) return jsonError(reply, 400, 'invalid_grant')
          await store.revokeSessionById(db, session.id, new Date(t))
          const { token: newRefresh } = await createSession(
            user,
            session.app_id,
            String(request.headers['user-agent'] || '').slice(0, 200) || null
          )
          const scopes = session.app_id === 'web' ? ['openid', 'profile'] : ['openid', 'profile', 'offline_access', 'usage']
          const accessToken = accessTokenFor(user, session.app_id, scopes)
          return {
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: ACCESS_TTL_SEC,
            refresh_token: newRefresh,
            id_token: accessToken,
            scope: scopes.join(' '),
          }
        }
        return jsonError(reply, 400, 'unsupported_grant_type')
      })

      app.get('/oauth/userinfo', async (request, reply) => {
        const header = String(request.headers.authorization || '')
        if (!/^Bearer\s+/i.test(header)) return jsonError(reply, 401, 'unauthorized')
        const payload = verifyJwt(header.replace(/^Bearer\s+/i, '').trim(), config.jwtSecret, now())
        if (!payload?.sub) return jsonError(reply, 401, 'invalid_token')
        const user = await store.findUserById(db, payload.sub)
        if (!user || user.deleted_at) return jsonError(reply, 401, 'invalid_token')
        const result: Record<string, unknown> = {
          sub: user.id,
          email: user.email,
          name: user.name,
          preferred_username: user.email.split('@')[0],
        }
        if (String(payload.scope || '').includes('usage')) {
          const since = new Date(now() - 30 * 86400000)
          const [total, byTask] = await Promise.all([
            store.getUsageTotal(db, user.id, since),
            store.getUsageByTask(db, user.id, since),
          ])
          result.usage = { days: 30, tokens: Number(total.tokens || 0), cost: Number(total.cost || 0), calls: Number(total.calls || 0), byTask }
        }
        return result
      })

      app.post('/oauth/revoke', async (request, reply) => {
        const body = (request.body || {}) as { token?: string }
        const token = String(body.token || '')
        if (token) await store.revokeSessionByHash(db, sha256Hex(token), new Date(now()))
        return { ok: true }
      })
    },
  }
}
