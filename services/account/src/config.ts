/**
 * 账号服务配置（M7）
 * 所有密钥来自环境变量 / 启动参数，绝不写进代码。
 */
export interface OAuthApp {
  id: string
  name: string
  redirectUris: string[]
  scopes: string[]
}

export interface AccountConfig {
  /** 对外地址，例如 https://auth.ugooto.cn（决定 issuer 与 WebAuthn RP ID） */
  publicOrigin: string
  /** HS256 JWT 密钥（生产务必用 ≥32 字节随机串） */
  jwtSecret: string
  adminToken: string
  apps: OAuthApp[]
  /** 开发环境把邮箱验证码打印到日志并在响应里返回 devCode（生产必须 false） */
  devOtpPrint: boolean
  /** 发信函数（SMTP 或测试替身）；不配置且非 dev 时无法发送验证码 */
  mailer?: (to: string, code: string) => Promise<void>
  /** 可注入时钟，便于测试过期逻辑 */
  now?: () => number
  rpName?: string
}

export const DEFAULT_APPS: OAuthApp[] = [
  {
    id: 'ugaeo-extension',
    name: 'UG·AEO 扩展',
    redirectUris: [
      'https://eejeckifacnncahjnbhnnpgmhcpbgdlb.chromiumapp.org/',
      'https://eejeckifacnncahjnbhnnpgmhcpbgdlb.chromiumapp.org',
    ],
    scopes: ['openid', 'profile', 'offline_access', 'usage'],
  },
]

export function appOriginOf(publicOrigin: string): string {
  return publicOrigin.replace(/\/+$/, '')
}

export function loadConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AccountConfig {
  const publicOrigin = appOriginOf(env.PUBLIC_ORIGIN || 'http://localhost:8787')
  const extraRedirects = (env.OAUTH_REDIRECT_URIS || '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
  const apps = DEFAULT_APPS.map(app => ({
    ...app,
    redirectUris: [...new Set([...app.redirectUris, ...extraRedirects])],
  }))
  const devOtpPrint = env.DEV_OTP_PRINT === 'true' || env.NODE_ENV !== 'production'
  return {
    publicOrigin,
    jwtSecret: env.JWT_SECRET || 'dev-only-secret-change-me-please-32bytes',
    adminToken: env.ADMIN_TOKEN || '',
    apps,
    devOtpPrint,
  }
}

export function resolveConfig(overrides: Partial<AccountConfig> | undefined, adminToken: string): AccountConfig {
  const base = loadConfigFromEnv()
  const merged: AccountConfig = {
    ...base,
    adminToken: adminToken || base.adminToken,
    ...(overrides || {}),
  }
  if (!overrides?.apps) merged.apps = base.apps
  merged.publicOrigin = appOriginOf(merged.publicOrigin)
  return merged
}
