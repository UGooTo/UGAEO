/**
 * 发布前预检（纯函数）
 *
 * 在用户点「发布」之前就把问题说清楚：哪些平台能发、哪些要先去登录、
 * 哪些平台还不支持图文卡片、AI 没配好时只用规则标题……
 * 真正的执行在扩展侧（publish-service），这里只负责判定，方便单测与复用。
 */
import type { ContentProject } from '../content/types'

export interface PreflightPlatform {
  id: string
  name: string
  isAuthenticated?: boolean
  needsProbe?: boolean
  authMode?: string
  homepage?: string
  /** false 表示词条/投稿等无法自动写入的平台 */
  canAutoPublish?: boolean
  /** 是否接入图文卡片发布；只有明确为 false 才拦截图文 */
  supportsImageText?: boolean
}

export type PreflightBlockReason = 'login' | 'image_text_unsupported' | 'no_capability' | 'unknown_platform'

export interface PreflightBlocked {
  id: string
  name: string
  reason: PreflightBlockReason
  message: string
  homepage?: string
}

export interface PreflightReady {
  id: string
  name: string
  /** 登录态待实测：仍可发，失败时由结果说明 */
  needsProbe: boolean
  /** 发布模式下是否会自动点发布（否则只落草稿） */
  auto: boolean
}

export interface PreflightWarning {
  id: string
  message: string
  platform?: string
  fix?: 'generate_cards' | 'login' | 'ai_config' | 'trim_title'
}

export interface PreflightInput {
  project: Pick<ContentProject, 'type' | 'title' | 'summary' | 'master'>
  platforms: PreflightPlatform[]
  platformIds: string[]
  mode: 'draft' | 'publish'
  aiReady?: boolean
  /** 目标平台建议标题上限（不传则不校验） */
  titleMax?: number
}

/** v5.3C：图文兜底——不支持一键发布的平台改为手动上传（导出 PNG 图片包 + 复制文案） */
export interface PreflightManualFallback {
  id: string
  name: string
  homepage?: string
  /** 兜底方式说明（界面直接展示） */
  message: string
}

export interface PreflightResult {
  ready: PreflightReady[]
  blocked: PreflightBlocked[]
  warnings: PreflightWarning[]
  /** 图文项目里不支持一键图文的平台（兜底：导出图片包 + 复制文案手动上传） */
  manualFallback: PreflightManualFallback[]
  summary: { total: number; ready: number; blocked: number; auto: number }
}

/** 已接入「上传图文」链路的平台（适配器 imageText.enabled） */
export const IMAGE_TEXT_PLATFORMS: string[] = ['xiaohongshu', 'douyin-graphic']

export function preflightPublish(input: PreflightInput): PreflightResult {
  const metaById = new Map(input.platforms.map(p => [p.id, p]))
  const ready: PreflightReady[] = []
  const blocked: PreflightBlocked[] = []
  const warnings: PreflightWarning[] = []
  const manualFallback: PreflightManualFallback[] = []
  const seen = new Set<string>()

  const isImageText = input.project.type === 'imagetext'

  for (const id of input.platformIds) {
    if (seen.has(id)) continue
    seen.add(id)
    const meta = metaById.get(id)
    if (!meta) {
      blocked.push({ id, name: id, reason: 'unknown_platform', message: '平台不存在或已下线' })
      continue
    }
    if (meta.canAutoPublish === false) {
      blocked.push({
        id,
        name: meta.name,
        reason: 'no_capability',
        message: `${meta.name}不支持自动写入，请人工发布或改用只存草稿的平台`,
        homepage: meta.homepage,
      })
      continue
    }
    const needsLogin = meta.authMode !== 'public' && !meta.isAuthenticated && !meta.needsProbe
    if (needsLogin) {
      blocked.push({
        id,
        name: meta.name,
        reason: 'login',
        message: `未检测到${meta.name}登录态，请先登录后重新检测`,
        homepage: meta.homepage,
      })
      continue
    }
    if (isImageText && meta.supportsImageText === false) {
      blocked.push({
        id,
        name: meta.name,
        reason: 'image_text_unsupported',
        message: `${meta.name}暂不支持图文卡片一键发布，请改用兜底：导出 PNG 图片包 + 复制文案手动上传`,
        homepage: meta.homepage,
      })
      manualFallback.push({
        id,
        name: meta.name,
        ...(meta.homepage ? { homepage: meta.homepage } : {}),
        message: '导出 PNG 图片包并复制标题 + 文案 + 话题，手动上传到该平台',
      })
      continue
    }
    const needsProbe = !!meta.needsProbe && !meta.isAuthenticated
    ready.push({ id, name: meta.name, needsProbe, auto: input.mode === 'publish' })
  }

  // ---- 内容侧警告 ----
  if (input.mode === 'publish' && input.aiReady === false) {
    warnings.push({
      id: 'ai_not_configured',
      message: '还没有配置官方鱼骨API：发布时会只用规则标题，不会生成各平台标题与摘要',
      fix: 'ai_config',
    })
  }

  const title = (input.project.title || '').trim()
  if (!title) {
    warnings.push({ id: 'empty_title', message: '标题为空，发布前请先补一个标题', fix: 'trim_title' })
  } else if (input.titleMax && title.length > input.titleMax) {
    warnings.push({
      id: 'title_too_long',
      message: `标题 ${title.length} 字，超过平台建议上限 ${input.titleMax} 字，会被自动截断`,
      fix: 'trim_title',
    })
  }

  if (isImageText) {
    const pages = input.project.master.imageText?.pages || []
    const missing = pages.filter(page => !page.cardImage && !page.image).length
    if (pages.length === 0) {
      warnings.push({ id: 'no_pages', message: '图文还没有页面内容，请先生成或编辑卡片', fix: 'generate_cards' })
    } else if (missing > 0) {
      warnings.push({
        id: 'missing_cards',
        message: `有 ${missing} 页还没有卡片图，发布前会自动按文字合成 PNG`,
        fix: 'generate_cards',
      })
    }
  }

  return {
    ready,
    blocked,
    warnings,
    manualFallback,
    summary: {
      total: seen.size,
      ready: ready.length,
      blocked: blocked.length,
      auto: ready.filter(item => item.auto).length,
    },
  }
}
