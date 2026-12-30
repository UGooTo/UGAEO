/**
 * 账号服务用到的密码学工具（只用 node:crypto，不引额外依赖）
 * JWT 采用 HS256；PKCE 采用 S256；OTP 只存哈希不存明文。
 */
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

export function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function sha256Base64url(value: string): string {
  return base64url(createHash('sha256').update(value).digest())
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

export function newId(): string {
  return randomUUID()
}

/** 6 位数字验证码（使用 CSPRNG，不用 Math.random） */
export function generateOtpCode(): string {
  const num = randomBytes(4).readUInt32BE(0) % 1_000_000
  return String(num).padStart(6, '0')
}

/** PKCE S256 校验：base64url(sha256(verifier)) === challenge */
export function verifyPkceS256(verifier: string, challenge: string): boolean {
  if (!verifier || !challenge) return false
  const expected = sha256Base64url(verifier)
  if (expected.length !== challenge.length) return false
  try {
    return timingSafeEqual(Buffer.from(expected), Buffer.from(challenge))
  } catch {
    return false
  }
}

export interface JwtPayload {
  iss?: string
  sub?: string
  aud?: string
  email?: string
  name?: string
  scope?: string
  iat?: number
  exp?: number
  typ?: string
  [key: string]: unknown
}

function b64urlJson(value: unknown): string {
  return base64url(Buffer.from(JSON.stringify(value)))
}

export function signJwt(payload: JwtPayload, secret: string): string {
  const header = b64urlJson({ alg: 'HS256', typ: 'JWT' })
  const body = b64urlJson(payload)
  const signature = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url')
  return `${header}.${body}.${signature}`
}

export function verifyJwt(token: string, secret: string, nowMs = Date.now()): JwtPayload | null {
  const parts = (token || '').split('.')
  if (parts.length !== 3) return null
  const [header, body, signature] = parts
  const expected = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url')
  if (expected.length !== signature.length) return null
  try {
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return null
  } catch {
    return null
  }
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as JwtPayload
    if (typeof payload.exp === 'number' && payload.exp * 1000 <= nowMs) return null
    return payload
  } catch {
    return null
  }
}

/** 邮件验证码哈希：加盐（服务端 secret）后 sha256，DB 泄露也不能直接拿来登录 */
export function hashOtp(email: string, code: string, secret: string): string {
  return sha256Hex(`${email.toLowerCase()}::${code}::${secret}`)
}
