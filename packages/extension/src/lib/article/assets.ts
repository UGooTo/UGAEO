/**
 * 文章配图资产操作（v5.2 编辑 v1）
 *
 * 资产存 project.master.assets（dataURL）；正文用 `![alt](ugaeo-asset://<id>)` 引用；
 * 封面用 meta.coverAssetId 指向对应资产；导出 / 发布前由 core 的 resolveAssets 统一解析。
 */
import { assetUrl, type ContentAsset, type ContentProject } from '@ugaeo/core'

export function nextAssetId(now = Date.now()): string {
  return `a${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function addAsset(
  project: ContentProject,
  input: { dataUrl: string; prompt?: string; kind?: ContentAsset['kind'] },
  now = Date.now()
): { project: ContentProject; asset: ContentAsset } {
  const asset: ContentAsset = {
    id: nextAssetId(now),
    dataUrl: input.dataUrl,
    kind: input.kind || 'inline',
    createdAt: now,
    ...(input.prompt ? { prompt: input.prompt } : {}),
  }
  const assets = [...(project.master.assets || []), asset]
  return { project: { ...project, master: { ...project.master, assets } }, asset }
}

export function removeAsset(project: ContentProject, assetId: string): ContentProject {
  const assets = (project.master.assets || []).filter(asset => asset.id !== assetId)
  const meta = { ...(project.meta || {}) }
  if (meta.coverAssetId === assetId) delete meta.coverAssetId
  return { ...project, master: { ...project.master, assets }, meta }
}

/** 设为封面（旧封面资产降回 inline） */
export function setCoverAsset(project: ContentProject, assetId: string): ContentProject {
  const assets = (project.master.assets || []).map(asset => ({
    ...asset,
    kind: asset.id === assetId ? ('cover' as const) : asset.kind === 'cover' ? ('inline' as const) : asset.kind,
  }))
  return {
    ...project,
    master: { ...project.master, assets },
    meta: { ...(project.meta || {}), coverAssetId: assetId },
  }
}

export function appendAssetToMarkdown(markdown: string, assetId: string, alt = '配图'): string {
  const base = (markdown || '').replace(/\s+$/, '')
  const snippet = `![${alt}](${assetUrl(assetId)})`
  return base ? `${base}\n\n${snippet}` : snippet
}

export function coverAssetOf(project: ContentProject): ContentAsset | undefined {
  const coverId = (project.meta as Record<string, unknown> | undefined)?.coverAssetId
  const assets = project.master.assets || []
  return (
    (typeof coverId === 'string' ? assets.find(asset => asset.id === coverId) : undefined) ||
    assets.find(asset => asset.kind === 'cover')
  )
}

/** 本地图片 → dataURL（宽度超过 maxWidth 时等比压缩为 JPEG；GIF 与读取失败原样返回） */
export async function fileToDataUrl(file: File, maxWidth = 1280, quality = 0.85): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
  if (!raw) throw new Error('读取图片失败')
  if (file.type === 'image/gif') return raw
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('图片解析失败'))
      img.src = raw
    })
    if (image.width <= maxWidth) return raw
    const scale = maxWidth / image.width
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return raw
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', quality)
  } catch {
    return raw
  }
}
