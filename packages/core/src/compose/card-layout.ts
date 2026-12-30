/**
 * 卡片文字排版纯函数（供 Canvas 合成与单测使用）
 * 中文按字符宽度换行；英文按单词尽量不拆；超出最多行数用省略号。
 */
export interface CardTextLayout {
  lines: string[]
  truncated: boolean
}

function charWeight(ch: string): number {
  return /[\u0000-\u00ff]/.test(ch) ? 0.55 : 1
}

export function layoutCardText(text: string, maxUnitsPerLine: number, maxLines: number): CardTextLayout {
  const clean = (text || '').replace(/\s+/g, ' ').trim()
  if (!clean || maxUnitsPerLine <= 0 || maxLines <= 0) return { lines: [], truncated: false }
  const lines: string[] = []
  let line = ''
  let units = 0
  let truncated = false

  const pushLine = () => {
    if (line.trim()) lines.push(line.trim())
    line = ''
    units = 0
  }

  for (const rawToken of clean.split(/(\s+)/)) {
    if (!rawToken) continue
    if (/^\s+$/.test(rawToken)) {
      if (line && !line.endsWith(' ')) {
        line += ' '
        units += 0.55
      }
      continue
    }
    const tokens = /[\u4e00-\u9fff]/.test(rawToken) ? Array.from(rawToken) : Array.from(rawToken)
    for (const ch of tokens) {
      const w = charWeight(ch)
      if (units + w > maxUnitsPerLine && line.trim()) {
        if (lines.length + 1 >= maxLines) {
          truncated = true
          break
        }
        pushLine()
      }
      line += ch
      units += w
    }
    if (truncated) break
  }
  if (!truncated) pushLine()
  else if (line.trim() && lines.length < maxLines) {
    const trimmed = Array.from(line.trim())
    lines.push(`${trimmed.slice(0, Math.max(1, trimmed.length - 1)).join('')}…`)
  }
  return { lines: lines.slice(0, maxLines), truncated }
}
