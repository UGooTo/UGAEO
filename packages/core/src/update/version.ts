/**
 * 版本号比较（更新检查用）
 *
 * 只需要处理「x.y.z」这种主版本号 —— 扩展的 manifest version 只认这种格式，
 * 带后缀的 tag（如 v2.12.0-beta.1）在发布前会被 bump 脚本写成纯数字。
 * 但 GitHub 上的 tag 可能有人手写成 `v2.12` 或 `release-2.12.0`，所以先归一化。
 */

/** 取出版本号主体：去掉前缀 v / release-，只留数字与点 */
export function normalizeVersion(input: string): string {
  const matched = String(input).match(/(\d+(?:\.\d+)*)/)
  return matched ? matched[1] : '0'
}

/**
 * 比较两个版本号
 * @returns 负数表示 a < b，0 相等，正数表示 a > b
 */
export function compareVersions(a: string, b: string): number {
  const left = normalizeVersion(a).split('.').map(part => Number(part) || 0)
  const right = normalizeVersion(b).split('.').map(part => Number(part) || 0)
  const length = Math.max(left.length, right.length)

  for (let i = 0; i < length; i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

/** latest 是否比 current 新 */
export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0
}
