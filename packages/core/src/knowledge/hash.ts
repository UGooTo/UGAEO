import md5Lib from 'js-md5'

const md5 = md5Lib as unknown as (value: string) => string

/** 浏览器与 Node 通用的文本 hash（js-md5） */
export function hashText(value: string): string {
  return md5(value)
}

/** 统一换行、去首尾空白、压掉过多空行 */
export function normalizeKnowledgeText(raw: string): string {
  return (raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+$/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 粗略估算 token 数：中文按 0.8/字，英文按 0.3/字符（只用于预算，不追求精确） */
export function estimateTokens(text: string): number {
  if (!text) return 0
  let chinese = 0
  for (const ch of text) {
    if (/[\u4e00-\u9fff]/.test(ch)) chinese += 1
  }
  const rest = Math.max(0, text.length - chinese)
  return Math.ceil(chinese * 0.8 + rest * 0.3)
}
