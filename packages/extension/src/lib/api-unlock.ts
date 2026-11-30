/**
 * 修改 API 地址前的合规验证
 *
 * 注意：这不是安全边界 —— 代码在扩展包里，任何人都能翻源码看到这串数字。
 * 它的作用是给「把 Key 发到第三方中转站」这件事加一道确认动作，
 * 避免用户随手改地址把 Key 泄露出去。
 */
export const API_UNLOCK_CODE = '5584'

export function verifyUnlockCode(input: string | null | undefined): boolean {
  return (input ?? '').trim() === API_UNLOCK_CODE
}
