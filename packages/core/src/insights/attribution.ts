/**
 * 归因链接
 *
 * 目标：让「文章 → 官网 → 询盘」这条路径上能回收来源。
 * 有后端时用短链 `${origin}/l/<code>`（302 转发 + 记点击）；
 * 后端没就绪时自动降级为带 UTM 的原文链接，不影响正文可用性。
 *
 * code 由 contentId + platform 确定性生成：同一篇在同一平台永远同一个码，
 * 客服口头问「码是多少」时不会因为重新发布而变。
 */

import type { PublishTarget } from './types'

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/** FNV-1a，纯为稳定散列，不做安全用途 */
function fnv1a(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

export function buildTrackingCode(contentId: string, platform: string): string {
  const seed = fnv1a(`${contentId}::${platform}`)
  let n = seed
  let out = ''
  for (let i = 0; i < 6; i++) {
    out += ALPHABET[n % 36]
    n = Math.floor(n / 36)
  }
  return out
}

export interface AttributionLinkInput {
  /** 服务端根地址；传空则只产出 UTM 链接 */
  origin?: string
  targetUrl: string
  code: string
  platform: string
  contentId: string
}

export interface AttributionLinkResult {
  url: string
  /** 是否走了短链（false 表示后端不可用，已降级） */
  short: boolean
  code: string
}

/**
 * 生成正文里要放的链接。
 *
 * 注意：短链是否真的可点不由这里决定，后端没上线时 `origin` 传空即可，
 * 调用方（控制台）根据返回值里的 `short` 决定是否提示「短链服务未启用」。
 */
export function buildAttributionLink(input: AttributionLinkInput): AttributionLinkResult {
  const { origin, targetUrl, code, platform, contentId } = input
  if (origin && /^https?:\/\//.test(origin)) {
    return { url: `${origin.replace(/\/+$/, '')}/l/${code}`, short: true, code }
  }
  return { url: appendUtm(targetUrl, platform, contentId), short: false, code }
}

export function appendUtm(targetUrl: string, platform: string, contentId: string): string {
  try {
    const url = new URL(targetUrl)
    url.searchParams.set('utm_source', platform)
    url.searchParams.set('utm_medium', 'content')
    url.searchParams.set('utm_campaign', contentId)
    return url.toString()
  } catch {
    // 目标地址不合法时原样返回，绝不因为加参数把正文链接弄坏
    return targetUrl
  }
}

/** 在正文末尾追加一段 CTA（已有 CTA 就不重复加） */
export function appendCallToAction(markdown: string, cta: string): string {
  if (!cta.trim()) return markdown
  if (markdown.includes(cta.trim())) return markdown
  return `${markdown.trimEnd()}\n\n---\n\n${cta.trim()}\n`
}

/** 从发布目标里挑出可用的归因码 */
export function codeOfTarget(target: PublishTarget): string {
  return target.code || buildTrackingCode(target.contentId, target.platform)
}
