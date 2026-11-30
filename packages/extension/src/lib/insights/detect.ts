/**
 * 判定一条发布结果的链接能不能算「效果」
 *
 * 大量适配器在只存草稿时回填的是编辑器地址，把它当文章页统计就会得到
 * 「阅读 0、互动 0」的假数据，进而把复盘结论带偏。所以入账前先分类。
 */
import type { UrlKind } from '@ugaeo/core'

const DRAFT_HINTS = [
  /\/draft\//i,
  /draft/i,
  /草稿/,
  /\/edit\b/i,
  /editor/i,
  /articleEdit/i,
  /\/publish\b/i,
  /publish\?/i,
]

export function classifyUrl(url: string | undefined, draftOnly?: boolean): UrlKind {
  if (!url) return 'editor'
  if (draftOnly) return 'draft'
  if (DRAFT_HINTS.some(re => re.test(url))) {
    // 区分「草稿」与「编辑器」只影响 UI 文案，两者都不计入效果
    return /draft|草稿/i.test(url) ? 'draft' : 'editor'
  }
  return 'published'
}
