/**
 * 知识库文件导入统一入口（P1）：md / txt / html / docx / pdf
 */
import { extractDocxText, htmlDocumentToText } from '@ugaeo/core'
import { extractPdfText } from './pdf'

export interface ImportableFile {
  name: string
  size: number
  type?: string
  text: () => Promise<string>
  arrayBuffer: () => Promise<ArrayBuffer>
}

export interface ExtractedFile {
  title: string
  text: string
  sourceType: 'file'
}

const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_TEXT_CHARS = 2_000_000

export function titleFromFilename(name: string): string {
  return (name || '').replace(/\.[^.]+$/, '').trim() || '未命名资料'
}

export async function extractFileText(file: ImportableFile): Promise<ExtractedFile> {
  const name = file.name || ''
  const lower = name.toLowerCase()
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : ''
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`${name} 超过 10MB，已跳过（建议拆分或改用文字版）`)
  }
  let text = ''
  if (['md', 'markdown', 'txt'].includes(ext) || file.type === 'text/plain' || file.type === 'text/markdown') {
    text = await file.text()
  } else if (['html', 'htm'].includes(ext)) {
    text = htmlDocumentToText(await file.text())
  } else if (ext === 'docx' || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    text = await extractDocxText(new Uint8Array(await file.arrayBuffer()))
  } else if (ext === 'pdf' || file.type === 'application/pdf') {
    text = await extractPdfText(new Uint8Array(await file.arrayBuffer()))
  } else if (ext === 'doc') {
    throw new Error(`${name} 是旧版 .doc 格式，请在 Word/WPS 里另存为 .docx 后再导入`)
  } else {
    throw new Error(`${name} 暂不支持导入（支持 .md / .txt / .html / .docx / .pdf）`)
  }
  const clean = (text || '').replace(/\r\n?/g, '\n').trim()
  if (!clean) throw new Error(`${name} 没有可提取的文字`)
  if (clean.length > MAX_TEXT_CHARS) throw new Error(`${name} 文字超过 200 万字，请拆分后再导入`)
  return { title: titleFromFilename(name), text: clean, sourceType: 'file' }
}
