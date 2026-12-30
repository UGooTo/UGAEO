import Fastify, { type FastifyInstance } from 'fastify'
import type { Db } from './db'
import { registerTelemetryRoutes } from './telemetry'
import { registerAdminRoutes } from './admin'
import { registerMeRoutes } from './me'
import { createAuthService } from './auth'
import { resolveConfig, type AccountConfig } from './config'

export interface AppOptions {
  db: Db
  adminToken: string
  /** 覆盖默认配置（测试注入时钟 / 发信替身 / apps） */
  config?: Partial<AccountConfig>
  logger?: boolean
}

export function createApp(options: AppOptions): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 256 * 1024 })
  const config = resolveConfig(options.config, options.adminToken)
  const auth = createAuthService(options.db, config)

  app.get('/healthz', async () => ({ ok: true, service: 'ugaeo-account' }))
  registerTelemetryRoutes(app, options.db, auth)
  registerAdminRoutes(app, options.db, options.adminToken)
  auth.register(app)
  registerMeRoutes(app, options.db, auth, config)
  return app
}
