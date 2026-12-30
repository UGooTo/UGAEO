import Fastify, { type FastifyInstance } from 'fastify'
import type { Db } from './db'
import { registerTelemetryRoutes } from './telemetry'
import { registerAdminRoutes } from './admin'

export interface AppOptions {
  db: Db
  adminToken: string
  logger?: boolean
}

export function createApp(options: AppOptions): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 256 * 1024 })
  app.get('/healthz', async () => ({ ok: true, service: 'ugaeo-account' }))
  registerTelemetryRoutes(app, options.db)
  registerAdminRoutes(app, options.db, options.adminToken)
  return app
}
