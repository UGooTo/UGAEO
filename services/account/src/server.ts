/**
 * UG·AEO 自研轻账号服务入口（M1：遥测 + 管理统计；M7 接入 Passkey/邮箱验证码/OIDC）
 */
import { createApp } from './app'
import { createDb } from './db'

async function main() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('缺少环境变量 DATABASE_URL')
  const adminToken = process.env.ADMIN_TOKEN || ''
  if (!adminToken) throw new Error('缺少环境变量 ADMIN_TOKEN')

  const { db, close } = createDb(databaseUrl)
  const app = createApp({ db, adminToken, logger: true })
  const port = Number(process.env.PORT || 8787)

  const shutdown = async () => {
    await app.close().catch(() => undefined)
    await close().catch(() => undefined)
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)

  await app.listen({ host: '0.0.0.0', port })
  console.log(`[account] listening on :${port}`)
}

main().catch(error => {
  console.error('[account] fatal:', (error as Error).message)
  process.exit(1)
})
