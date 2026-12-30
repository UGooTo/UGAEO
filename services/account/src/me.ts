/**
 * 用户 API（M7）：/api/me 下的资料、用量、导出、注销、应用与设备会话
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { AccountConfig } from './config'
import type { Db } from './db'
import type { AuthService } from './auth'
import * as store from './store'
import type { UserRow } from './store'

function num(value: unknown): number {
  const n = Number(value || 0)
  return Number.isFinite(n) ? n : 0
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

export function registerMeRoutes(app: FastifyInstance, db: Db, auth: AuthService, _config: AccountConfig): void {
  async function requireUser(request: FastifyRequest, reply: FastifyReply): Promise<UserRow | null> {
    const user = await auth.resolveUser(request)
    if (!user) {
      reply.code(401).send({ ok: false, error: '请先登录' })
      return null
    }
    return user
  }

  app.get('/api/me', async (request, reply) => {
    const user = await requireUser(request, reply)
    if (!user) return
    return { ok: true, user: auth.publicUser(user) }
  })

  app.patch('/api/me', async (request, reply) => {
    const user = await requireUser(request, reply)
    if (!user) return
    const body = (request.body || {}) as { name?: unknown }
    if (typeof body.name !== 'string') return reply.code(400).send({ ok: false, error: 'name 必须是字符串' })
    const name = body.name.trim().slice(0, 60)
    if (!name) return reply.code(400).send({ ok: false, error: '昵称不能为空' })
    const updated = await store.updateUserName(db, user.id, name)
    return { ok: true, user: auth.publicUser(updated || { ...user, name }) }
  })

  app.get('/api/me/usage', async (request, reply) => {
    const user = await requireUser(request, reply)
    if (!user) return
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const [total, byTask, recent] = await Promise.all([
      store.getUsageTotal(db, user.id, monthStart),
      store.getUsageByTask(db, user.id, monthStart),
      store.getUsageRecent(db, user.id),
    ])
    return {
      ok: true,
      data: {
        month: { tokens: num(total.tokens), cost: num(total.cost), calls: num(total.calls) },
        byTask: byTask.map(row => ({
          taskType: row.task_type || 'unknown',
          calls: num(row.calls),
          tokens: num(row.tokens),
          cost: num(row.cost),
        })),
        recent: recent.map(row => ({
          taskType: row.task_type,
          model: row.model,
          promptTokens: num(row.prompt_tokens),
          completionTokens: num(row.completion_tokens),
          cost: row.cost === null ? null : num(row.cost),
          at: toIso(row.created_at),
        })),
      },
    }
  })

  app.get('/api/me/export', async (request, reply) => {
    const user = await requireUser(request, reply)
    if (!user) return
    const [passkeys, sessions, grants] = await Promise.all([
      store.listPasskeysByUser(db, user.id),
      store.listUserSessions(db, user.id),
      store.listUserGrants(db, user.id),
    ])
    return {
      ok: true,
      data: {
        exportedAt: new Date().toISOString(),
        user: auth.publicUser(user),
        passkeys: passkeys.map(pk => ({ id: pk.id, name: pk.name, createdAt: toIso(pk.created_at) })),
        sessions: sessions.map(s => ({ id: s.id, appId: s.app_id, createdAt: toIso(s.created_at), expiresAt: toIso(s.expires_at) })),
        apps: grants.map(g => ({ appId: g.app_id, name: g.name, scopes: g.scopes, createdAt: toIso(g.created_at) })),
      },
    }
  })

  app.get('/api/me/apps', async (request, reply) => {
    const user = await requireUser(request, reply)
    if (!user) return
    const grants = await store.listUserGrants(db, user.id)
    return {
      ok: true,
      data: grants.map(g => ({
        appId: g.app_id,
        name: g.name || g.app_id,
        scopes: Array.isArray(g.scopes) ? g.scopes : String(g.scopes || '').split(' ').filter(Boolean),
        createdAt: toIso(g.created_at),
      })),
    }
  })

  app.get('/api/me/sessions', async (request, reply) => {
    const user = await requireUser(request, reply)
    if (!user) return
    const sessions = await store.listUserSessions(db, user.id)
    return {
      ok: true,
      data: sessions.map(s => ({
        id: s.id,
        appId: s.app_id,
        userAgent: s.user_agent,
        createdAt: toIso(s.created_at),
        expiresAt: toIso(s.expires_at),
      })),
    }
  })

  app.delete('/api/me/sessions/:id', async (request, reply) => {
    const user = await requireUser(request, reply)
    if (!user) return
    const id = String((request.params as { id?: string })?.id || '')
    const session = await store.findSessionById(db, id)
    if (!session || session.user_id !== user.id) {
      // 越权访问别人的会话与访问不存在的资源一样处理，不泄露存在性
      return reply.code(404).send({ ok: false, error: '会话不存在' })
    }
    await store.revokeSessionById(db, id, new Date())
    return { ok: true }
  })

  app.delete('/api/me', async (request, reply) => {
    const user = await requireUser(request, reply)
    if (!user) return
    const now = new Date()
    await store.softDeleteUser(db, user.id, now)
    await store.revokeUserSessions(db, user.id, now)
    reply.header('set-cookie', 'ug_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0')
    return { ok: true }
  })
}
