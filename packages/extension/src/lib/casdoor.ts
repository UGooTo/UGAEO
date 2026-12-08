/**
 * Casdoor 账号读写
 *
 * 为什么用 /api/get-account 而不是 OIDC 的 /api/userinfo：
 * userinfo 只回标准声明（sub / name / email），拿不到 score（积分）、tag（会员等级）、
 * avatar、phone —— 个人中心要的就是这些。get-account 带 Bearer token 能返回完整用户对象。
 *
 * 写入走 /api/update-user：Casdoor 会按「组织 → 个人页设置项」的白名单校验字段，
 * 我们这边只提交改动过的字段 + 必填标识，避免把别人的字段覆盖成空。
 */
import { getAccessToken, OIDC_AUTHORITY } from './oidc'

/** Casdoor 用户对象里我们关心的部分（完整对象有 180+ 字段，不做全量建模） */
export interface CasdoorUser {
  owner: string
  name: string
  displayName?: string
  email?: string
  phone?: string
  avatar?: string
  score?: number
  tag?: string
  /** 自定义属性（Casdoor 的 properties map，用来放 VIP 到期等非标准字段） */
  properties?: Record<string, string>
  id?: string
  createdTime?: string
}

async function authHeaders(): Promise<Record<string, string> | null> {
  const token = await getAccessToken()
  if (!token) return null
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
}

/** 读当前登录用户的完整资料 */
export async function fetchAccount(): Promise<CasdoorUser | null> {
  const headers = await authHeaders()
  if (!headers) return null

  try {
    const response = await fetch(`${OIDC_AUTHORITY}/api/get-account`, { headers, cache: 'no-store' })
    if (!response.ok) return null
    const data = (await response.json()) as { status?: string; data?: CasdoorUser }
    if (data.status && data.status !== 'ok') return null
    return data.data || null
  } catch {
    return null
  }
}

/**
 * 更新资料
 *
 * 必须回传**完整**用户对象：Casdoor 的 update-user 会逐字段比对，
 * 缺失的字段按「改成空」处理 —— 少传 id 会直接报 "The ID is immutable."，
 * 昵称、头像、properties 全都改不动。踩过这个坑，所以这里用 `{ ...current, ...patch }`。
 */
export async function updateAccount(
  current: CasdoorUser,
  patch: Partial<Pick<CasdoorUser, 'displayName' | 'avatar' | 'phone' | 'email' | 'score' | 'properties'>>,
): Promise<{ ok: boolean; message?: string }> {
  const headers = await authHeaders()
  if (!headers) return { ok: false, message: '登录已过期，请重新登录' }

  // 先取最新一份：界面上的对象可能已过期（别人在账号中心改过），
  // 用旧对象写回会把对方的修改覆盖成空值（Casdoor 会报 Display name cannot be empty）
  const latest = (await fetchAccount()) || current

  const body = {
    ...latest,
    ...patch,
    // 定位用的两个键必须保留原值，防止 patch 意外带进来
    owner: current.owner,
    name: current.name,
  }

  try {
    const response = await fetch(
      `${OIDC_AUTHORITY}/api/update-user?id=${encodeURIComponent(`${current.owner}/${current.name}`)}`,
      { method: 'POST', headers, body: JSON.stringify(body) },
    )
    const data = (await response.json().catch(() => ({}))) as { status?: string; msg?: string }
    if (!response.ok || (data.status && data.status !== 'ok')) {
      return { ok: false, message: data.msg || `更新失败（${response.status}）` }
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

/**
 * 用户在哪几个应用里登录过（用来做「已关联产品」）
 *
 * Casdoor 没有直接的「用户-应用」绑定表，最接近的事实依据是签发的 token 记录：
 * 有 token 就说明用过那个应用。拿不到时返回空数组，界面显示「暂无关联」而不是报错。
 */
export interface LinkedApp {
  application: string
  lastUsedAt: number
  expiresAt: number
}

export async function fetchLinkedApps(user: CasdoorUser): Promise<LinkedApp[]> {
  const headers = await authHeaders()
  if (!headers) return []

  try {
    const response = await fetch(
      `${OIDC_AUTHORITY}/api/get-tokens?owner=${encodeURIComponent(user.owner)}&user=${encodeURIComponent(user.name)}`,
      { headers, cache: 'no-store' },
    )
    if (!response.ok) return []
    const data = (await response.json()) as {
      data?: Array<{ application?: string; createdTime?: string; expiresIn?: number }>
    }
    const rows = Array.isArray(data.data) ? data.data : []
    const byApp = new Map<string, LinkedApp>()

    for (const row of rows) {
      const app = row.application
      if (!app) continue
      const created = row.createdTime ? Date.parse(row.createdTime) : Date.now()
      const previous = byApp.get(app)
      if (!previous || created > previous.lastUsedAt) {
        byApp.set(app, {
          application: app,
          lastUsedAt: created,
          expiresAt: created + (row.expiresIn || 0) * 1000,
        })
      }
    }
    return [...byApp.values()].sort((a, b) => b.lastUsedAt - a.lastUsedAt)
  } catch {
    return []
  }
}

/** tag → 会员等级（Casdoor 用 tag 字段存等级，业务侧只认这三个前缀） */
export type PlanTier = 'free' | 'vip' | 'svip'

export function planFromTag(tag: string | undefined): PlanTier {
  const value = (tag || '').toLowerCase().trim()
  // 兼容两套标签命名：
  // 1) 类型式：vip / svip（推荐，配合到期时间表示时长）
  // 2) 等级式：vip_0 普通 / vip_1 月度 / vip_2 年度
  if (!value || value === 'free' || value === 'vip_0' || value === 'guest') return 'free'
  if (value.startsWith('svip')) return 'svip'
  if (value.startsWith('vip')) return 'vip'
  return 'free'
}

export const PLAN_LABEL: Record<PlanTier, string> = {
  free: '普通用户',
  vip: 'VIP 会员',
  svip: 'SVIP 会员',
}
