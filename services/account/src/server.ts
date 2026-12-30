/**
 * UG·AEO 自研轻账号服务入口（M1：遥测 + 管理统计；M7 接入 Passkey/邮箱验证码/OIDC）
 */
import nodemailer from 'nodemailer'
import { createApp } from './app'
import { createDb } from './db'

function buildMailer() {
  const host = process.env.SMTP_HOST
  if (!host) return undefined
  const transport = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 465),
    secure: Number(process.env.SMTP_PORT || 465) === 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' }
      : undefined,
  })
  const from = process.env.SMTP_FROM || 'UG 通行证 <no-reply@ugooto.cn>'
  return async (to: string, code: string) => {
    await transport.sendMail({
      from,
      to,
      subject: `UG 通行证登录验证码：${code}`,
      text: `你的 UG 通行证登录验证码是 ${code}，10 分钟内有效。如果不是你本人操作，请忽略这封邮件。`,
    })
  }
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('缺少环境变量 DATABASE_URL')
  const adminToken = process.env.ADMIN_TOKEN || ''
  if (!adminToken) throw new Error('缺少环境变量 ADMIN_TOKEN')

  const { db, close } = createDb(databaseUrl)
  const mailer = buildMailer()
  const app = createApp({
    db,
    adminToken,
    logger: true,
    config: {
      publicOrigin: process.env.PUBLIC_ORIGIN || 'http://localhost:8787',
      jwtSecret: process.env.JWT_SECRET || '',
      devOtpPrint: process.env.DEV_OTP_PRINT === 'true',
      ...(mailer ? { mailer } : {}),
    },
  })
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
