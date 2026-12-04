/**
 * AI 文章草稿（发布页「第二条线」的数据源）
 *
 * 和 pendingArticle 分开存：pendingArticle 是「从页面 / 飞书抓来的原文」，
 * 这里是「AI 生成的文章」。发布页要同时展示两条，共用一个 key 会互相覆盖 ——
 * 用户生成一篇 AI 稿，之前抓的那篇就没了。
 */
import type { Article } from '../console/lib/types'

const KEY = 'aiArticleDraft'

export async function loadAIArticle(): Promise<Article | null> {
  try {
    const stored = await chrome.storage.local.get(KEY)
    const value = stored[KEY] as Article | undefined
    if (!value || typeof value !== 'object' || !value.title) return null
    return value
  } catch {
    return null
  }
}

export async function saveAIArticle(article: Article | null): Promise<void> {
  if (!article) {
    await chrome.storage.local.remove(KEY)
    return
  }
  await chrome.storage.local.set({ [KEY]: article })
}
