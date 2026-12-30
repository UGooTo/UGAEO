/**
 * 复盘仓库（reviews 表）
 */
import type { Review } from '@ugaeo/core'
import { dbGetAll, dbPut, serialWrite } from './db'

export async function listReviews(): Promise<Review[]> {
  const all = await dbGetAll<Review>('reviews')
  return all.sort((a, b) => b.createdAt - a.createdAt)
}

export async function latestReview(): Promise<Review | null> {
  const list = await listReviews()
  return list[0] || null
}

export function saveReview(review: Review): Promise<void> {
  return serialWrite(() => dbPut('reviews', review))
}
