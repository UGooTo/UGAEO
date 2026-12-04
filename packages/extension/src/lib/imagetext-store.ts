/**
 * 图文草稿的本地存储
 *
 * 和文章（PENDING_ARTICLE_KEY）分开存：两者结构完全不同，共用一个 key 会让
 * 「切到图文模式再切回来」把文章草稿冲掉。
 */
import { emptyImageTextDraft, type ImageTextDraft } from '@ugaeo/core'

const KEY = 'imageTextDraft'

export async function loadImageText(): Promise<ImageTextDraft> {
  try {
    const stored = await chrome.storage.local.get(KEY)
    const draft = stored[KEY] as ImageTextDraft | undefined
    if (!draft || typeof draft !== 'object' || !Array.isArray(draft.pages)) {
      return emptyImageTextDraft()
    }
    return {
      ...emptyImageTextDraft(),
      ...draft,
      pages: draft.pages.filter(page => page && typeof page.id === 'string'),
    }
  } catch {
    return emptyImageTextDraft()
  }
}

export async function saveImageText(draft: ImageTextDraft): Promise<void> {
  await chrome.storage.local.set({ [KEY]: { ...draft, updatedAt: Date.now() } })
}
