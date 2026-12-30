/**
 * 预检适配：把控制台平台列表 + 项目 + AI 状态组装成 core 的 preflight 输入
 */
import { IMAGE_TEXT_PLATFORMS, preflightPublish, type ContentProject, type PreflightResult } from '@ugaeo/core'
import type { Platform } from '../../console/lib/types'
import { canAutoPublish } from '../../console/lib/publish-flow'

export function toPreflightPlatform(platform: Platform): {
  id: string
  name: string
  isAuthenticated: boolean
  needsProbe: boolean
  authMode: string
  homepage: string
  canAutoPublish: boolean
  supportsImageText: boolean
} {
  return {
    id: platform.id,
    name: platform.name,
    isAuthenticated: platform.isAuthenticated,
    needsProbe: platform.needsProbe === true,
    authMode: platform.authMode || 'cookie',
    homepage: platform.homepage,
    canAutoPublish: canAutoPublish(platform),
    supportsImageText: IMAGE_TEXT_PLATFORMS.includes(platform.id),
  }
}

export function runPreflight(
  project: Pick<ContentProject, 'type' | 'title' | 'summary' | 'master'>,
  platforms: Platform[],
  platformIds: string[],
  mode: 'draft' | 'publish',
  aiReady: boolean
): PreflightResult {
  return preflightPublish({
    project,
    platforms: platforms.map(toPreflightPlatform),
    platformIds,
    mode,
    aiReady,
  })
}
