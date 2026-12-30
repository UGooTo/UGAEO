/**
 * 结构感知切片
 *
 * - 先按 Markdown 标题层级分区（记录 headingPath，回答时能定位来源小节）；
 * - 区块内按段落聚合到 maxChars，保留 overlap 字符尾作为上下文；
 * - 表格 / 代码块整块处理，超长才按行拆；长段落按句切，不硬截断。
 */
import { hashText, normalizeKnowledgeText } from './hash'

export interface ChunkOptions {
  maxChars?: number
  minChars?: number
  overlap?: number
}

export interface ChunkDraft {
  order: number
  text: string
  headingPath: string[]
  chars: number
  hash: string
}

export const DEFAULT_CHUNK_OPTIONS: Required<ChunkOptions> = {
  maxChars: 600,
  minChars: 120,
  overlap: 60,
}

interface Section {
  headingPath: string[]
  lines: string[]
}

function flushSection(sections: Section[], current: Section, lines: string[]): void {
  const body = lines.join('\n').trim()
  if (!body) return
  sections.push({ headingPath: current.headingPath, lines: [body] })
}

/** 把一段长文本按句子切到不超过 maxChars */
function splitLongText(text: string, maxChars: number): string[] {
  const sentences = text.split(/(?<=[。！？!?；;\n])/)
  const out: string[] = []
  let buf = ''
  for (const sentence of sentences) {
    if (!sentence) continue
    if (buf && buf.length + sentence.length > maxChars) {
      out.push(buf.trim())
      buf = ''
    }
    if (sentence.length > maxChars) {
      // 单句仍超长：按固定长度硬切
      let rest = sentence
      while (rest.length > maxChars) {
        out.push(rest.slice(0, maxChars).trim())
        rest = rest.slice(maxChars)
      }
      buf = rest
    } else {
      buf += sentence
    }
  }
  if (buf.trim()) out.push(buf.trim())
  return out.filter(Boolean)
}

/** 按空行拆段落；表格与代码块保持完整 */
function splitBlocks(body: string): string[] {
  const lines = body.split('\n')
  const blocks: string[] = []
  let buf: string[] = []
  let inCode = false
  const flush = () => {
    const text = buf.join('\n').trim()
    if (text) blocks.push(text)
    buf = []
  }
  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inCode = !inCode
      buf.push(line)
      if (!inCode) flush()
      continue
    }
    if (inCode) {
      buf.push(line)
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      buf.push(line)
      continue
    }
    // 表格结束后遇到普通行：先把表格冲出去
    if (buf.length && /^\s*\|/.test(buf[0]) && !/^\s*\|/.test(line)) flush()
    if (!line.trim()) {
      flush()
      continue
    }
    buf.push(line)
  }
  flush()
  return blocks
}

export function chunkKnowledgeText(rawText: string, options: ChunkOptions = {}): ChunkDraft[] {
  const opts = { ...DEFAULT_CHUNK_OPTIONS, ...options }
  const normalized = normalizeKnowledgeText(rawText)
  if (!normalized) return []

  // 1) 按标题分区
  const sections: Section[] = []
  const headingStack: Array<{ level: number; title: string }> = []
  let current: Section = { headingPath: [], lines: [] }
  const lines = normalized.split('\n')
  for (const line of lines) {
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (match) {
      flushSection(sections, current, current.lines)
      const level = match[1].length
      const title = match[2].trim()
      while (headingStack.length && headingStack[headingStack.length - 1].level >= level) headingStack.pop()
      headingStack.push({ level, title })
      current = { headingPath: headingStack.map(h => h.title), lines: [] }
      continue
    }
    current.lines.push(line)
  }
  flushSection(sections, current, current.lines)

  // 2) 按段落聚合
  const chunks: ChunkDraft[] = []
  const pushChunk = (text: string, headingPath: string[]) => {
    const clean = text.trim()
    if (!clean) return
    // 相邻块加 overlap 尾部：只在同 section 内且不是第一块
    chunks.push({
      order: chunks.length,
      text: clean,
      headingPath,
      chars: clean.length,
      hash: hashText(clean),
    })
  }

  for (const section of sections) {
    const body = section.lines.join('\n')
    const blocks = splitBlocks(body)
    let buf = ''
    let prevTail = ''
    const emit = () => {
      const text = buf.trim()
      if (!text) return
      const withTail = prevTail && !text.startsWith(prevTail) ? `${prevTail}\n${text}` : text
      pushChunk(withTail, section.headingPath)
      prevTail = opts.overlap > 0 ? text.slice(-opts.overlap) : ''
      buf = ''
    }

    for (const block of blocks) {
      if (block.length > opts.maxChars) {
        emit()
        for (const part of splitLongText(block, opts.maxChars)) {
          const withTail = prevTail ? `${prevTail}\n${part}` : part
          pushChunk(withTail, section.headingPath)
          prevTail = opts.overlap > 0 ? part.slice(-opts.overlap) : ''
        }
        continue
      }
      if (buf && buf.length + block.length + 2 > opts.maxChars) emit()
      buf = buf ? `${buf}\n\n${block}` : block
    }
    emit()
  }
  return chunks
}
