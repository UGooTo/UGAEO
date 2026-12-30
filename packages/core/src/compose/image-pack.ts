/**
 * 图文卡片 PNG 图片包（P1）
 *
 * 把每页合成好的卡片图（dataURL）打成一个 zip：01.png / 02.png … + caption.txt，
 * 供不支持图文一键发布的平台「导出手动上传」兜底。
 */
import JSZip from 'jszip'

export interface ImagePackInput {
  title: string
  caption: string
  tags?: string[]
  /** 按页顺序的 dataURL（data:image/...;base64,...） */
  images: string[]
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; ext: string } | null {
  const match = /^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/s.exec((dataUrl || '').trim())
  if (!match) return null
  const mime = match[1].toLowerCase()
  const ext = mime === 'jpeg' || mime === 'jpg' ? 'jpg' : mime === 'webp' ? 'webp' : 'png'
  const binary = atob(match[2].replace(/\s+/g, ''))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return { bytes, ext }
}

export async function buildImagePackZip(input: ImagePackInput): Promise<Uint8Array> {
  const zip = new JSZip()
  let count = 0
  for (const image of input.images || []) {
    const parsed = dataUrlToBytes(image)
    if (!parsed) continue
    count += 1
    const name = String(count).padStart(2, '0')
    zip.file(`${name}.${parsed.ext}`, parsed.bytes)
  }
  if (!count) throw new Error('还没有合成好的卡片图，请先生成卡片图')
  const caption = [input.title || '', '', input.caption || '', input.tags?.length ? `\n#${input.tags.join(' #')}` : '']
    .join('\n')
    .trim()
  zip.file('caption.txt', caption || '（无文案）')
  zip.file(
    '说明.txt',
    '这是 UG·AEO 导出的图文卡片图片包。\n01、02… 是按页顺序的卡片图，caption.txt 是配文与话题。\n在支持图文的平台手动上传图片并粘贴配文即可发布。\n'
  )
  return zip.generateAsync({ type: 'uint8array' })
}
