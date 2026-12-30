/**
 * 数据访问层（M7）：只放 SQL，不写业务规则，便于路由与测试复用。
 */
import type { Db } from './db'

export interface UserRow {
  id: string
  email: string
  name: string | null
  status: string
  created_at: Date | string
  last_login_at: Date | string | null
  deleted_at: Date | string | null
}

export interface OtpRow {
  id: string
  email: string
  code_hash: string
  purpose: string
  expires_at: Date | string
  consumed_at: Date | string | null
  created_at: Date | string
}

export interface SessionRow {
  id: string
  user_id: string
  app_id: string
  refresh_token_hash: string
  user_agent: string | null
  expires_at: Date | string
  revoked_at: Date | string | null
  created_at: Date | string
}

export interface PasskeyRow {
  id: string
  user_id: string
  credential_id: string
  public_key: Buffer | Uint8Array
  counter: string | number
  transports: unknown
  name: string | null
  created_at: Date | string
}

export async function findUserByEmail(db: Db, email: string): Promise<UserRow | null> {
  const res = await db.query<UserRow>('SELECT * FROM users WHERE email = $1 LIMIT 1', [email])
  return res.rows[0] || null
}

export async function findUserById(db: Db, id: string): Promise<UserRow | null> {
  const res = await db.query<UserRow>('SELECT * FROM users WHERE id = $1 LIMIT 1', [id])
  return res.rows[0] || null
}

export async function createUser(db: Db, id: string, email: string, name: string | null, now: Date): Promise<UserRow> {
  const res = await db.query<UserRow>(
    "INSERT INTO users (id, email, name, status, created_at) VALUES ($1, $2, $3, 'active', $4) RETURNING *",
    [id, email, name, now]
  )
  return res.rows[0]
}

export async function touchLogin(db: Db, id: string, now: Date): Promise<void> {
  await db.query('UPDATE users SET last_login_at = $2 WHERE id = $1', [id, now])
}

export async function updateUserName(db: Db, id: string, name: string): Promise<UserRow | null> {
  const res = await db.query<UserRow>('UPDATE users SET name = $2 WHERE id = $1 RETURNING *', [id, name])
  return res.rows[0] || null
}

export async function softDeleteUser(db: Db, id: string, now: Date): Promise<void> {
  await db.query("UPDATE users SET deleted_at = $2, status = 'deleted' WHERE id = $1", [id, now])
}

export async function insertOtp(db: Db, input: {
  id: string
  email: string
  codeHash: string
  purpose: string
  expiresAt: Date
  ip: string | null
  createdAt: Date
}): Promise<void> {
  await db.query(
    'INSERT INTO email_otps (id, email, code_hash, purpose, expires_at, ip, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [input.id, input.email, input.codeHash, input.purpose, input.expiresAt, input.ip, input.createdAt]
  )
}

export async function findLatestOtp(db: Db, email: string, purpose: string): Promise<OtpRow | null> {
  const res = await db.query<OtpRow>(
    'SELECT * FROM email_otps WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1',
    [email, purpose]
  )
  return res.rows[0] || null
}

export async function consumeOtp(db: Db, id: string, now: Date): Promise<void> {
  await db.query('UPDATE email_otps SET consumed_at = $2 WHERE id = $1', [id, now])
}

export async function insertSession(db: Db, input: {
  id: string
  userId: string
  appId: string
  tokenHash: string
  userAgent: string | null
  expiresAt: Date
  createdAt: Date
}): Promise<SessionRow> {
  const res = await db.query<SessionRow>(
    'INSERT INTO sessions (id, user_id, app_id, refresh_token_hash, user_agent, expires_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *',
    [input.id, input.userId, input.appId, input.tokenHash, input.userAgent, input.expiresAt, input.createdAt]
  )
  return res.rows[0]
}

export async function findSessionByHash(db: Db, tokenHash: string): Promise<SessionRow | null> {
  const res = await db.query<SessionRow>('SELECT * FROM sessions WHERE refresh_token_hash = $1 LIMIT 1', [tokenHash])
  return res.rows[0] || null
}

export async function findSessionById(db: Db, id: string): Promise<SessionRow | null> {
  const res = await db.query<SessionRow>('SELECT * FROM sessions WHERE id = $1 LIMIT 1', [id])
  return res.rows[0] || null
}

export async function revokeSessionById(db: Db, id: string, now: Date): Promise<void> {
  await db.query('UPDATE sessions SET revoked_at = $2 WHERE id = $1', [id, now])
}

export async function revokeSessionByHash(db: Db, tokenHash: string, now: Date): Promise<void> {
  await db.query('UPDATE sessions SET revoked_at = $2 WHERE refresh_token_hash = $1', [tokenHash, now])
}

export async function revokeUserSessions(db: Db, userId: string, now: Date): Promise<void> {
  await db.query('UPDATE sessions SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL', [userId, now])
}

export async function listUserSessions(db: Db, userId: string): Promise<SessionRow[]> {
  const res = await db.query<SessionRow>(
    'SELECT * FROM sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC',
    [userId]
  )
  return res.rows
}

export async function insertPasskey(db: Db, input: {
  id: string
  userId: string
  credentialId: string
  publicKey: Buffer
  counter: number
  transports: unknown
  name: string | null
  createdAt: Date
}): Promise<void> {
  await db.query(
    'INSERT INTO passkeys (id, user_id, credential_id, public_key, counter, transports, name, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [input.id, input.userId, input.credentialId, input.publicKey, input.counter, JSON.stringify(input.transports || []), input.name, input.createdAt]
  )
}

export async function listPasskeysByUser(db: Db, userId: string): Promise<PasskeyRow[]> {
  const res = await db.query<PasskeyRow>('SELECT * FROM passkeys WHERE user_id = $1 ORDER BY created_at DESC', [userId])
  return res.rows
}

export async function findPasskeyByCredentialId(db: Db, credentialId: string): Promise<PasskeyRow | null> {
  const res = await db.query<PasskeyRow>('SELECT * FROM passkeys WHERE credential_id = $1 LIMIT 1', [credentialId])
  return res.rows[0] || null
}

export async function updatePasskeyCounter(db: Db, id: string, counter: number): Promise<void> {
  await db.query('UPDATE passkeys SET counter = $2 WHERE id = $1', [id, counter])
}

export interface GrantRow {
  app_id: string
  scopes: string[] | string
  created_at: Date | string
  name: string | null
}

export async function listUserGrants(db: Db, userId: string): Promise<GrantRow[]> {
  const res = await db.query<GrantRow>(
    'SELECT g.app_id, g.scopes, g.created_at, a.name FROM grants g LEFT JOIN apps a ON a.id = g.app_id WHERE g.user_id = $1 AND g.revoked_at IS NULL ORDER BY g.created_at DESC',
    [userId]
  )
  return res.rows
}

export interface UsageTotalRow {
  tokens: string | number
  cost: string | number
  calls: string | number
}

export interface UsageByTaskRow {
  task_type: string | null
  calls: string | number
  tokens: string | number
  cost: string | number
}

export interface UsageRecentRow {
  task_type: string | null
  model: string | null
  prompt_tokens: number | null
  completion_tokens: number | null
  cost: string | number | null
  created_at: Date | string
}

export async function getUsageTotal(db: Db, userId: string, since: Date): Promise<UsageTotalRow> {
  const res = await db.query<UsageTotalRow>(
    'SELECT COALESCE(SUM(prompt_tokens + completion_tokens), 0)::bigint AS tokens, COALESCE(SUM(cost), 0)::numeric AS cost, COUNT(*)::int AS calls FROM usage_ledger WHERE user_id = $1 AND created_at >= $2',
    [userId, since]
  )
  return res.rows[0] || { tokens: 0, cost: 0, calls: 0 }
}

export async function getUsageByTask(db: Db, userId: string, since: Date): Promise<UsageByTaskRow[]> {
  const res = await db.query<UsageByTaskRow>(
    'SELECT task_type, COUNT(*)::int AS calls, COALESCE(SUM(prompt_tokens + completion_tokens), 0)::bigint AS tokens, COALESCE(SUM(cost), 0)::numeric AS cost FROM usage_ledger WHERE user_id = $1 AND created_at >= $2 GROUP BY task_type ORDER BY tokens DESC LIMIT 5',
    [userId, since]
  )
  return res.rows
}

export async function getUsageRecent(db: Db, userId: string): Promise<UsageRecentRow[]> {
  const res = await db.query<UsageRecentRow>(
    'SELECT task_type, model, prompt_tokens, completion_tokens, cost, created_at FROM usage_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10',
    [userId]
  )
  return res.rows
}
