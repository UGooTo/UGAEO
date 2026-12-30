/**
 * 匿名使用统计（v4 P0）
 *
 * 只上报元数据（事件名 + 白名单字段），绝不上传标题、正文、图片、API Key、Cookie、
 * 联系方式与平台账号名。队列持久化在 chrome.storage.local，失败保留待下次重试。
 */
import {
  APP_ID,
  TELEMETRY_BATCH_SIZE,
  TELEMETRY_ENDPOINT,
  TELEMETRY_MAX_QUEUE,
  TELEMETRY_QUEUE_KEY,
} from './config'
import { getInstallId } from './install'
import { getValidAccessToken } from './auth'

export type TelemetryPropValue = string | number | boolean

export interface TelemetryEvent {
  name: string
  props?: Record<string, TelemetryPropValue>
  ts: number
}

export const TELEMETRY_EVENTS = new Set([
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

/** 允许上报的 props 键白名单（多余字段直接丢弃，防止误传敏感信息） */
export const TELEMETRY_PROP_KEYS = new Set([
  'type',
  'mode',
  'platform',
  'platform_count',
  'success',
  'error_code',
  'task_type',
  'model_tier',
  'knowledge_used',
  'tokens',
  'cost',
  'duration_ms',
  'source_type',
  'chars',
  'channel',
  'inferred',
  'status',
  'version',
  'reason',
  'result',
  'from',
])

export function sanitizeProps(
  props?: Record<string, unknown>
): Record<string, TelemetryPropValue> | undefined {
  if (!props) return undefined
  const out: Record<string, TelemetryPropValue> = {}
  for (const [key, value] of Object.entries(props)) {
    if (!TELEMETRY_PROP_KEYS.has(key)) continue
    if (typeof value === 'string') out[key] = value.slice(0, 80)
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value
    else if (typeof value === 'boolean') out[key] = value
  }
  return Object.keys(out).length ? out : undefined
}

async function isEnabled(): Promise<boolean> {
  const stored = await chrome.storage.local.get('telemetryEnabled')
  return stored.telemetryEnabled !== false
}

function extensionVersion(): string {
  try {
    return chrome.runtime.getManifest?.().version || '0.0.0'
  } catch {
    return '0.0.0'
  }
}

let queueLock: Promise<unknown> = Promise.resolve()
function withQueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = queueLock.then(fn, fn)
  queueLock = run.catch(() => undefined)
  return run
}

async function readQueue(): Promise<TelemetryEvent[]> {
  const stored = await chrome.storage.local.get(TELEMETRY_QUEUE_KEY)
  const raw = stored[TELEMETRY_QUEUE_KEY]
  return Array.isArray(raw) ? (raw as TelemetryEvent[]) : []
}

async function writeQueue(queue: TelemetryEvent[]): Promise<void> {
  await chrome.storage.local.set({ [TELEMETRY_QUEUE_KEY]: queue.slice(-TELEMETRY_MAX_QUEUE) })
}

/** 记录一个事件（不抛错；未开启统计或事件名不在白名单直接忽略） */
export async function trackEvent(
  name: string,
  props?: Record<string, unknown>
): Promise<void> {
  try {
    if (!TELEMETRY_EVENTS.has(name)) return
    if (!(await isEnabled())) return
    const clean = sanitizeProps(props)
    const event: TelemetryEvent = { name, ...(clean ? { props: clean } : {}), ts: Date.now() }
    const size = await withQueue(async () => {
      const queue = await readQueue()
      queue.push(event)
      await writeQueue(queue)
      return queue.length
    })
    if (size >= TELEMETRY_BATCH_SIZE) void flushTelemetry()
  } catch {
    // 统计失败绝不能影响业务
  }
}

/**
 * 发送待上报事件（最多一批 20 条）
 * 成功则移除已发送事件；失败保留队列等待下次。
 */
export async function flushTelemetry(): Promise<{ ok: boolean; sent: number; pending: number }> {
  try {
    if (!(await isEnabled())) return { ok: true, sent: 0, pending: 0 }
    const queue = await withQueue(async () => readQueue())
    if (queue.length === 0) return { ok: true, sent: 0, pending: 0 }
    if (typeof fetch !== 'function') return { ok: false, sent: 0, pending: queue.length }

    const batch = queue.slice(0, TELEMETRY_BATCH_SIZE)
    const installId = await getInstallId()
    // 已登录时带上 Bearer，服务端把匿名安装与账号关联（不登录也能上报）
    let token: string | null = null
    try {
      token = await getValidAccessToken()
    } catch {
      token = null
    }
    const response = await fetch(TELEMETRY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({
        appId: APP_ID,
        installId,
        version: extensionVersion(),
        events: batch,
      }),
    })
    if (!response.ok) return { ok: false, sent: 0, pending: queue.length }

    const pending = await withQueue(async () => {
      const current = await readQueue()
      // 队列期间可能有新事件追加：按已发送条数裁剪，避免误删新事件
      const rest = current.slice(batch.length)
      await writeQueue(rest)
      return rest.length
    })
    return { ok: true, sent: batch.length, pending }
  } catch {
    return { ok: false, sent: 0, pending: -1 }
  }
}

/** 文本类统计的轻量帮助：事件白名单外的值一律截断 */
export function errorCodeOf(error: unknown): string {
  const message = (error as Error)?.message || String(error || 'unknown')
  if (/timeout|超时/i.test(message)) return 'timeout'
  if (/401|key|密钥|unauthorized/i.test(message)) return 'auth'
  if (/402|额度|quota/i.test(message)) return 'quota'
  if (/429|频繁|rate/i.test(message)) return 'rate_limit'
  if (/network|fetch|网络/i.test(message)) return 'network'
  return 'other'
}
