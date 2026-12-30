/**
 * 匿名统计采集：/api/telemetry/events
 *
 * 服务端同样做白名单校验（不信任客户端），只收元数据字段；
 * 事件数组上限 50 条，字符串截断 80 字符。
 */
import type { FastifyInstance } from 'fastify'
import type { Db } from './db'
import type { AuthService } from './auth'

export const ALLOWED_EVENTS = new Set([
  'install',
  'app_open',
  'onboarding_complete',
  'generate_started',
  'generate_succeeded',
  'generate_failed',
  'project_saved',
  'knowledge_added',
  'publish_started',
  'publish_platform_result',
  'publish_completed',
  'lead_created',
  'review_generated',
  'export_package',
  'ai_error',
])

export const ALLOWED_PROP_KEYS = new Set([
  'type', 'mode', 'platform', 'platform_count', 'success', 'error_code',
  'task_type', 'model_tier', 'knowledge_used', 'tokens', 'cost', 'duration_ms',
  'source_type', 'chars', 'channel', 'inferred', 'status', 'version', 'reason',
  'result', 'from',
])

export interface CleanEvent {
  name: string
  props: Record<string, string | number | boolean>
  ts: number
}

export interface CleanBatch {
  appId: string
  installId: string
  version: string
  events: CleanEvent[]
}

const ID_RE = /^[A-Za-z0-9._-]{6,80}$/

function cleanProps(raw: unknown): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object') return {}
  const out: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_PROP_KEYS.has(key)) continue
    if (typeof value === 'string') out[key] = value.slice(0, 80)
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value
    else if (typeof value === 'boolean') out[key] = value
  }
  return out
}

export function parseTelemetryBatch(
  body: unknown
): { ok: true; batch: CleanBatch } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: '请求体必须为 JSON 对象' }
  const raw = body as Record<string, unknown>
  const appId = typeof raw.appId === 'string' ? raw.appId.trim() : ''
  const installId = typeof raw.installId === 'string' ? raw.installId.trim() : ''
  const version = typeof raw.version === 'string' ? raw.version.trim().slice(0, 40) : ''
  if (!ID_RE.test(appId)) return { ok: false, error: 'appId 非法' }
  if (!ID_RE.test(installId)) return { ok: false, error: 'installId 非法' }
  if (!Array.isArray(raw.events) || raw.events.length === 0) return { ok: false, error: 'events 不能为空' }
  if (raw.events.length > 50) return { ok: false, error: '单批最多 50 条事件' }

  const events: CleanEvent[] = []
  for (const item of raw.events) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const name = typeof record.name === 'string' ? record.name : ''
    if (!ALLOWED_EVENTS.has(name)) continue
    const ts = typeof record.ts === 'number' && Number.isFinite(record.ts) ? record.ts : Date.now()
    events.push({ name, props: cleanProps(record.props), ts })
  }
  if (events.length === 0) return { ok: false, error: '没有合法事件' }
  return { ok: true, batch: { appId, installId, version, events } }
}

export async function saveTelemetry(db: Db, batch: CleanBatch, userId?: string | null): Promise<void> {
  const uid = userId || null
  await db.query(
    `INSERT INTO installations (install_id, app_id, user_id, version, first_seen_at, last_seen_at)
     VALUES ($1, $2, $4, $3, now(), now())
     ON CONFLICT (install_id, app_id)
     DO UPDATE SET user_id = COALESCE(EXCLUDED.user_id, installations.user_id),
                   version = COALESCE(EXCLUDED.version, installations.version), last_seen_at = now()`,
    [batch.installId, batch.appId, batch.version || null, uid]
  )
  await db.query(
    `INSERT INTO events (app_id, user_id, install_id, name, props, client_ts)
     SELECT $1, $4, $2, x.name, COALESCE(x.props, '{}'::jsonb), to_timestamp(x.ts / 1000.0)
     FROM jsonb_to_recordset($3::jsonb) AS x(name text, props jsonb, ts bigint)`,
    [
      batch.appId,
      batch.installId,
      JSON.stringify(batch.events.map(e => ({ name: e.name, props: e.props, ts: e.ts }))),
      uid,
    ]
  )
}

export function registerTelemetryRoutes(app: FastifyInstance, db: Db, auth?: AuthService): void {
  app.post('/api/telemetry/events', async (request, reply) => {
    const parsed = parseTelemetryBatch(request.body)
    if (!parsed.ok) {
      return reply.code(400).send({ ok: false, error: parsed.error })
    }
    // 登录用户带 Authorization 时把匿名安装与账号关联（不强制登录，失败按匿名处理）
    let userId: string | null = null
    if (auth) {
      try {
        const user = await auth.resolveUser(request)
        userId = user ? user.id : null
      } catch {
        userId = null
      }
    }
    await saveTelemetry(db, parsed.batch, userId)
    return { ok: true, accepted: parsed.batch.events.length }
  })
}
