import { describe, expect, it } from 'vitest'
import { createApp } from './app'
import { parseTelemetryBatch } from './telemetry'
import type { Db } from './db'

function fakeDb(handler?: (sql: string) => Array<Record<string, unknown>>) {
  const calls: Array<{ sql: string; params?: unknown[] }> = []
  const db: Db = {
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params })
      const rows = handler ? handler(sql) : [{ c: 1 }]
      return { rows: rows as never[], rowCount: rows.length }
    },
  }
  return { db, calls }
}

describe('匿名遥测校验', () => {
  it('白名单裁剪 props，拒绝非法 appId / 空事件 / 超额批次', () => {
    expect(parseTelemetryBatch(null).ok).toBe(false)
    expect(parseTelemetryBatch({ appId: 'x', installId: 'install-123456', events: [{ name: 'app_open' }] }).ok).toBe(false)
    const ok = parseTelemetryBatch({
      appId: 'ugaeo-extension',
      installId: 'install-123456',
      version: '3.0.0',
      events: [
        { name: 'generate_succeeded', props: { tokens: 12, secret: 'should-drop', text: '正文' }, ts: 1000 },
        { name: 'unknown_event', props: {} },
      ],
    })
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.batch.events).toHaveLength(1)
      expect(ok.batch.events[0].props).toEqual({ tokens: 12 })
    }
    const many = Array.from({ length: 51 }, () => ({ name: 'app_open', ts: 1 }))
    expect(parseTelemetryBatch({ appId: 'ugaeo-extension', installId: 'install-123456', events: many }).ok).toBe(false)
  })
})

describe('遥测路由', () => {
  it('上报成功写 installations 与 events 两张表', async () => {
    const { db, calls } = fakeDb()
    const app = createApp({ db, adminToken: 'adm' })
    const res = await app.inject({
      method: 'POST',
      url: '/api/telemetry/events',
      payload: {
        appId: 'ugaeo-extension',
        installId: 'install-123456',
        version: '3.0.0',
        events: [{ name: 'app_open', ts: 1000 }],
      },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ ok: true, accepted: 1 })
    expect(calls.some(c => /INSERT INTO installations/.test(c.sql))).toBe(true)
    expect(calls.some(c => /INSERT INTO events/.test(c.sql))).toBe(true)
    await app.close()
  })

  it('非法请求返回 400 且不写库', async () => {
    const { db, calls } = fakeDb()
    const app = createApp({ db, adminToken: 'adm' })
    const res = await app.inject({ method: 'POST', url: '/api/telemetry/events', payload: { appId: 'x' } })
    expect(res.statusCode).toBe(400)
    expect(calls).toHaveLength(0)
    await app.close()
  })
})

describe('管理统计', () => {
  it('需要 Bearer ADMIN_TOKEN；无令牌 401', async () => {
    const { db } = fakeDb()
    const app = createApp({ db, adminToken: 'adm' })
    const res = await app.inject({ method: 'GET', url: '/admin/api/overview' })
    expect(res.statusCode).toBe(401)
    await app.close()
  })

  it('返回安装/活跃/漏斗等口径', async () => {
    const { db } = fakeDb(sql => {
      if (/FROM installations WHERE app_id = \$1 AND first_seen/.test(sql)) return [{ c: 2 }]
      if (/FROM users WHERE deleted_at IS NULL AND created_at/.test(sql)) return [{ c: 3 }]
      if (/GROUP BY version/.test(sql)) return [{ version: '3.0.0', c: 5 }]
      if (/INSTALLATIONS|installations/i.test(sql) && /count/.test(sql)) return [{ c: 10 }]
      if (/count\(DISTINCT install_id\)/.test(sql)) return [{ c: 4 }]
      return [{ c: 7 }]
    })
    const app = createApp({ db, adminToken: 'adm' })
    const res = await app.inject({
      method: 'GET',
      url: '/admin/api/overview?days=7',
      headers: { authorization: 'Bearer adm' },
    })
    expect(res.statusCode).toBe(200)
    const data = res.json().data
    expect(data.days).toBe(7)
    expect(data.installed).toBe(10)
    expect(data.newInstalls).toBe(2)
    expect(data.versions).toEqual([{ version: '3.0.0', count: 5 }])
    await app.close()
  })
})
