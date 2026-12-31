/**
 * 选题库仓库（topicIdeas 表，v5.1）
 */
import type { TopicIdea, TopicSource, TopicStatus } from '@ugaeo/core'
import { dbDelete, dbGetAll, dbPut, serialWrite } from './db'

export async function listTopicIdeas(): Promise<TopicIdea[]> {
  const all = await dbGetAll<TopicIdea>('topicIdeas')
  return all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
}

export function saveTopicIdea(idea: TopicIdea): Promise<void> {
  return serialWrite(() => dbPut('topicIdeas', idea))
}

export function deleteTopicIdea(id: string): Promise<void> {
  return serialWrite(() => dbDelete('topicIdeas', id))
}

export interface NewTopicInput {
  title: string
  source?: TopicSource
  angle?: string
  audience?: string
  platform?: string
  hotContext?: TopicIdea['hotContext']
  status?: TopicStatus
}

export function newTopicIdea(input: NewTopicInput): TopicIdea {
  const now = Date.now()
  return {
    id: `topic-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    title: input.title.trim(),
    ...(input.angle ? { angle: input.angle } : {}),
    ...(input.audience ? { audience: input.audience } : {}),
    ...(input.platform ? { platform: input.platform } : {}),
    source: input.source || 'manual',
    ...(input.hotContext ? { hotContext: input.hotContext } : {}),
    status: input.status || 'todo',
    createdAt: now,
    updatedAt: now,
  }
}

export function isTopicStatus(value: unknown): value is TopicStatus {
  return value === 'todo' || value === 'writing' || value === 'done' || value === 'dropped'
}
