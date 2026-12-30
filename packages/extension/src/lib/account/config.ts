/**
 * 账号与统计服务端地址（v4）
 *
 * 自研 UG 通行证与匿名统计共用同一轻服务；P0 只启用事件采集，
 * 登录（Passkey + 邮箱验证码）在 M7 接入，前端入口受 ACCOUNT_ENABLED 开关控制。
 */
export const ACCOUNT_API_ORIGIN = 'https://auth.ugooto.cn'
/** OIDC 公开客户端 ID（PKCE 流程，无 client_secret） */
export const OIDC_CLIENT_ID = 'ugaeo-extension'
export const ACCOUNT_SCOPES = 'openid profile offline_access usage'
export const ACCOUNT_SESSION_KEY = 'accountSession'
export const APP_ID = 'ugaeo-extension'
export const TELEMETRY_ENDPOINT = `${ACCOUNT_API_ORIGIN}/api/telemetry/events`
export const TELEMETRY_BATCH_SIZE = 20
export const TELEMETRY_QUEUE_KEY = 'telemetryQueue'
export const TELEMETRY_MAX_QUEUE = 200
