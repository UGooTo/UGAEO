/**
 * 正文配图资产（v5.2 编辑 v1）
 *
 * 正文里用 `![alt](ugaeo-asset://<id>)` 短链引用配图，dataURL 存在 project.master.assets；
 * 预览、导出、发布前统一用 resolveAssets 把短链换成 dataURL（找不到的引用原样保留，不吞内容）。
 */
import type { ContentAsset } from './types'

export const ASSET_SCHEME = 'ugaeo-asset://'

export function assetUrl(id: string): string {
  return `${ASSET_SCHEME}${id}`
}

const ASSET_REF = /!\[([^\]]*)\]\(ugaeo-asset:\/\/([^)\s]+)\)/g

/** 把正文里的 `ugaeo-asset://<id>` 解析成 dataURL；未知 id 保留短链 */
export function resolveAssets(markdown: string, assets?: ContentAsset[]): string {
  if (!markdown) return ''
  if (!assets?.length) return markdown
  const map = new Map(assets.map(asset => [asset.id, asset.dataUrl]))
  return markdown.replace(ASSET_REF, (whole: string, alt: string, id: string) => {
    const dataUrl = map.get(id)
    return dataUrl ? `![${alt}](${dataUrl})` : whole
  })
}

/** 正文引用了哪些资产 id（按出现顺序去重） */
export function extractAssetIds(markdown: string): string[] {
  const ids: string[] = []
  for (const match of (markdown || '').matchAll(ASSET_REF)) {
    const id = match[2]
    if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}
