/**
 * 只读管理统计：/admin/api/overview?days=30
 *
 * 用 Bearer ADMIN_TOKEN 保护；返回安装 / 注册 / 活跃 / 激活漏斗 / 版本文案。
 */
import type { FastifyInstance } from 'fastify'
import type { Db } from './db'

interface CountRow {
  c: number | string
}

function num(row: CountRow | undefined): number {
  const value = Number(row?.c || 0)
  return Number.isFinite(value) ? value : 0
}

export async function getOverview(db: Db, days: number, appId = 'ugaeo-extension') {
  const safeDays = Math.min(365, Math.max(1, Math.floor(days || 30)))
  const [installed, newInstalls, registered, newUsers, dau, wau, mau, publishes, aiTokens, activated, publishedUsers, versions] =
    await Promise.all([
      db.query<CountRow>(`SELECT count(*)::int AS c FROM installations WHERE app_id = $1`, [appId]),
      db.query<CountRow>(`SELECT count(*)::int AS c FROM installations WHERE app_id = $1 AND first_seen_at >= now() - ($2 || ' days')::interval`, [appId, String(safeDays)]),
      db.query<CountRow>(`SELECT count(*)::int AS c FROM users WHERE deleted_at IS NULL`),
      db.query<CountRow>(`SELECT count(*)::int AS c FROM users WHERE deleted_at IS NULL AND created_at >= now() - ($1 || ' days')::interval`, [String(safeDays)]),
      db.query<CountRow>(`SELECT count(DISTINCT install_id)::int AS c FROM events WHERE app_id = $1 AND received_at >= now() - interval '1 day'`, [appId]),
      db.query<CountRow>(`SELECT count(DISTINCT install_id)::int AS c FROM events WHERE app_id = $1 AND received_at >= now() - interval '7 days'`, [appId]),
      db.query<CountRow>(`SELECT count(DISTINCT install_id)::int AS c FROM events WHERE app_id = $1 AND received_at >= now() - interval '30 days'`, [appId]),
      db.query<CountRow>(`SELECT count(*)::int AS c FROM events WHERE app_id = $1 AND name = 'publish_completed' AND received_at >= now() - ($2 || ' days')::interval`, [appId, String(safeDays)]),
      db.query<CountRow>(`SELECT COALESCE(sum((props->>'tokens')::bigint), 0)::bigint AS c FROM events WHERE app_id = $1 AND name = 'generate_succeeded' AND received_at >= now() - ($2 || ' days')::interval`, [appId, String(safeDays)]),
      db.query<CountRow>(`SELECT count(DISTINCT install_id)::int AS c FROM events WHERE app_id = $1 AND name IN ('generate_succeeded', 'publish_completed')`, [appId]),
      db.query<CountRow>(`SELECT count(DISTINCT install_id)::int AS c FROM events WHERE app_id = $1 AND name = 'publish_completed'`, [appId]),
      db.query<{ version: string | null; c: number | string }>(
        `SELECT version, count(*)::int AS c FROM installations WHERE app_id = $1 GROUP BY version ORDER BY c DESC LIMIT 10`,
        [appId]
      ),
    ])

  const installedCount = num(installed.rows[0])
  return {
    appId,
    days: safeDays,
    installed: installedCount,
    newInstalls: num(newInstalls.rows[0]),
    registered: num(registered.rows[0]),
    newUsers: num(newUsers.rows[0]),
    dau: num(dau.rows[0]),
    wau: num(wau.rows[0]),
    mau: num(mau.rows[0]),
    publishes: num(publishes.rows[0]),
    aiTokens: num(aiTokens.rows[0]),
    funnel: {
      installed: installedCount,
      activated: num(activated.rows[0]),
      published: num(publishedUsers.rows[0]),
    },
    versions: versions.rows.map(r => ({ version: r.version || 'unknown', count: num({ c: r.c }) })),
  }
}

export function registerAdminRoutes(app: FastifyInstance, db: Db, adminToken: string): void {
  app.get('/admin/api/overview', async (request, reply) => {
    const header = String(request.headers.authorization || '')
    if (!adminToken || header !== `Bearer ${adminToken}`) {
      return reply.code(401).send({ ok: false, error: 'unauthorized' })
    }
    const query = (request.query || {}) as { days?: string }
    const days = Number(query.days || 30)
    const data = await getOverview(db, Number.isFinite(days) ? days : 30)
    return { ok: true, data }
  })
}
