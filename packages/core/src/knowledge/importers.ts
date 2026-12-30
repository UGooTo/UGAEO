/**
 * 文档导入器（P1）：把 .docx / .html 抽成纯文本（只取文本层）
 *
 * docx 用 JSZip 读 word/document.xml 后剥标签，不引额外依赖；
 * 正文只保留段落与表格文字，图片与样式丢弃（知识库切片只需要文字）。
 */
import JSZip from 'jszip'

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16))
      } catch {
        return ''
      }
    })
    .replace(/&#(\d+);/g, (_, num) => {
      try {
        return String.fromCodePoint(Number(num))
      } catch {
        return ''
      }
    })
    .replace(/&amp;/g, '&')
}

/** HTML 文件转纯文本（去脚本样式，块级元素换行） */
export function htmlDocumentToText(html: string): string {
  return decodeXmlEntities(
    (html || '')
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, '')
      .replace(/<\/(p|div|section|article|h[1-6]|li|tr|blockquote|pre)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/t[dh]>/gi, '\t')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** word/document.xml → 纯文本（保留段落换行、制表符，表格单元格用制表符分隔） */
export function docxXmlToText(xml: string): string {
  const body = /<w:body[^>]*>([\s\S]*?)<\/w:body>/i.exec(xml || '')?.[1] || xml || ''
  const text = body
    .replace(/<w:tab[^>]*\/>/gi, '\t')
    .replace(/<w:br[^>]*\/>|<w:cr[^>]*\/>/gi, '\n')
    .replace(/<\/w:p>\s*<\/w:tc>/gi, '\t')
    .replace(/<\/w:p>/gi, '\n')
    .replace(/<\/w:tc>/gi, '\t')
    .replace(/<[^>]+>/g, '')
  return decodeXmlEntities(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 从 .docx 二进制里抽取正文文本；文件损坏或不是 docx 时抛出可读中文错误 */
export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    throw new Error('不是有效的 .docx 文件（无法解压）')
  }
  const entry = zip.file('word/document.xml')
  if (!entry) throw new Error('这个 .docx 缺少正文（word/document.xml），请确认文件未加密或未损坏')
  const xml = await entry.async('string')
  const text = docxXmlToText(xml)
  if (!text) throw new Error('这个 .docx 里没有可提取的文字')
  return text
}
