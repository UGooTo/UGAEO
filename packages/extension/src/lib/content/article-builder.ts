/**
 * ContentProject → 发布用 Article（纯函数）
 *
 * 只做字段映射，不发请求；发布服务与单测共用同一份组装逻辑。
 * 平台适配结果（variants）里的标题 / 摘要 / 标签会带进 platformTitles / platformBriefs，
 * 让「AI 一键发布」直接复用已生成的平台版本，不必重复调用 AI。
 */
import { resolveAssets, type Article, type ContentProject, type PlatformBrief } from '@ugaeo/core'

export function buildArticleFromProject(project: ContentProject): Article {
  const platformTitles: Record<string, string> = {}
  const platformBriefs: Record<string, PlatformBrief> = {}

  for (const [platform, variant] of Object.entries(project.variants || {})) {
    if (variant?.title) platformTitles[platform] = variant.title
    if (variant?.title || variant?.summary || (variant?.tags && variant.tags.length)) {
      platformBriefs[platform] = {
        title: variant.title || project.title,
        summary: variant.summary || project.summary || '',
        tags: variant.tags || project.tags || [],
      }
    }
  }

  if (project.type === 'imagetext') {
    const draft = project.master.imageText
    const caption = draft?.caption || project.summary || ''
    const images = (draft?.pages || [])
      .map(page => page.cardImage || page.image)
      .filter((src): src is string => !!src)
    return {
      title: draft?.title || project.title,
      summary: caption,
      tags: draft?.tags?.length ? draft.tags : project.tags,
      markdown: caption,
      contentType: 'imagetext',
      images,
      ...(Object.keys(platformTitles).length ? { platformTitles } : {}),
      ...(Object.keys(platformBriefs).length ? { platformBriefs } : {}),
      source: { platform: 'ai', url: '' },
    }
  }

  // v5.2：正文里的 ugaeo-asset://<id> 在发布 / 导出前统一解析成 dataURL（旧项目无资产时原样返回）
  const assets = project.master.assets || []
  const markdown = resolveAssets(project.master.markdown || '', assets)
  const coverAssetId = (project.meta as Record<string, unknown> | undefined)?.coverAssetId
  const cover =
    project.master.cover ||
    (typeof coverAssetId === 'string' ? assets.find(asset => asset.id === coverAssetId)?.dataUrl : undefined) ||
    assets.find(asset => asset.kind === 'cover')?.dataUrl
  return {
    title: project.title,
    summary: project.summary,
    tags: project.tags,
    markdown,
    html: project.master.html,
    cover,
    ...(Object.keys(platformTitles).length ? { platformTitles } : {}),
    ...(Object.keys(platformBriefs).length ? { platformBriefs } : {}),
    source: { platform: 'ai', url: '' },
  }
}
