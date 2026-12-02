/**
 * 账号位（AccountSlot）
 *
 * 这是整个台账的口径单位：**一个平台可能有多个账号位**（小红书创作号 / 企业号 / 私信号）。
 * 以前把「入口身份」当成「平台」，统计、配额、风控都会串 —— 这里用一个编码把身份说清楚。
 *
 * 编码格式：`{brand}.{platformId}.{role}.{seq}`
 * 例：`ugooto.xiaohongshu.business.01`
 *
 * 注意：**扩展不做多账号登录切换**。一个账号位对应一个浏览器 Profile
 * （Cookie 本来就不支持同域多账号）。`slot_code` 只用来标记「当前这个 Profile 是谁」，
 * 让发布流水与数据能正确归因。
 */
import type { AccountRole } from './catalog'

export interface SlotCodeInput {
  brand: string
  platformId: string
  role: AccountRole
  seq: number
}

export interface AccountSlot extends SlotCodeInput {
  code: string
  /** 账号昵称，用户可空着，检测到登录态后回填 */
  label?: string
  /** 每日发布上限，按能力层给默认值 */
  dailyQuota: number
  enabled: boolean
  note?: string
}

const SEGMENT = /^[a-z0-9][a-z0-9-]*$/

/** 组装账号位编码；参数不合法时直接抛，避免把脏数据写进台账 */
export function buildSlotCode(input: SlotCodeInput): string {
  const brand = input.brand.trim().toLowerCase()
  const platformId = input.platformId.trim().toLowerCase()
  if (!SEGMENT.test(brand)) throw new Error(`brand 不合法：${input.brand}`)
  if (!SEGMENT.test(platformId)) throw new Error(`platformId 不合法：${input.platformId}`)
  if (!Number.isInteger(input.seq) || input.seq < 1 || input.seq > 99) {
    throw new Error(`seq 必须是 1-99 的整数：${input.seq}`)
  }
  const seq = String(input.seq).padStart(2, '0')
  return `${brand}.${platformId}.${input.role}.${seq}`
}

/** 解析账号位编码；格式不对返回 null，不抛错（历史数据可能不规范） */
export function parseSlotCode(code: string): SlotCodeInput | null {
  const parts = (code || '').trim().toLowerCase().split('.')
  if (parts.length !== 4) return null
  const [brand, platformId, role, seqText] = parts
  if (!SEGMENT.test(brand) || !SEGMENT.test(platformId)) return null
  const seq = Number(seqText)
  if (!Number.isInteger(seq) || seq < 1 || seq > 99) return null
  return { brand, platformId, role: role as AccountRole, seq }
}

/**
 * 日配额默认值
 *
 * 依据是台账里「宁可加账号位，不可加单号频次」这条原则：数字给保守值，
 * 想多发就多开账号位，而不是把单号拉到平台的风控线。
 */
export function defaultDailyQuota(tier: string): number {
  if (tier === 'L1') return 3
  if (tier === 'L2') return 2
  if (tier === 'L3') return 1
  if (tier === 'L4') return 0
  return 1
}

/** 同一平台多个账号位时，按 seq 升序排列 */
export function sortSlots(slots: AccountSlot[]): AccountSlot[] {
  return [...slots].sort((a, b) => {
    if (a.platformId !== b.platformId) return a.platformId.localeCompare(b.platformId)
    if (a.role !== b.role) return a.role.localeCompare(b.role)
    return a.seq - b.seq
  })
}
