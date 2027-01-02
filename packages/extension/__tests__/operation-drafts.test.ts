/**
 * 操作暂存（operation drafts）
 *
 * 保证：写一半的草稿、AI 结果写入后能按 key 读回、索引带 label 与时间；
 * 单条删除与全部清空都能同时清掉数据与索引。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { mockStorage } from '../vitest.setup'
import {
  OP_DRAFT_PREFIX,
  clearOperationDrafts,
  listOperationDrafts,
  readOperationDraft,
  removeOperationDraft,
  writeOperationDraft,
} from '../src/lib/operation-drafts'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

beforeEach(() => {
  for (const key of Object.keys(mockStorage)) delete mockStorage[key]
})

describe('操作暂存读写', () => {
  it('写入后能读回原值，并在索引里带 label 与更新时间', async () => {
    await writeOperationDraft('topics:recommend', { ideas: [{ title: '选题 A' }], at: 123 }, '找选题 · AI 推荐结果')
    const value = await readOperationDraft<{ ideas: Array<{ title: string }>; at: number }>('topics:recommend')
    expect(value).toEqual({ ideas: [{ title: '选题 A' }], at: 123 })
    expect(mockStorage[`${OP_DRAFT_PREFIX}topics:recommend`]).toBeTruthy()

    const list = await listOperationDrafts()
    expect(list).toHaveLength(1)
    expect(list[0].key).toBe('topics:recommend')
    expect(list[0].label).toBe('找选题 · AI 推荐结果')
    expect(list[0].updatedAt).toBeGreaterThan(0)
  })

  it('删除单条后读不到，索引也同步移除', async () => {
    await writeOperationDraft('workspace:write', { topic: '半截草稿' }, '去创作 · 写作表单')
    await writeOperationDraft('topics:input', '关键词', '找选题 · 选题输入草稿')
    await removeOperationDraft('workspace:write')
    expect(await readOperationDraft('workspace:write')).toBeNull()
    const list = await listOperationDrafts()
    expect(list.map(item => item.key)).toEqual(['topics:input'])
  })

  it('清空操作暂存会清掉数据与索引，返回清掉的条数', async () => {
    await writeOperationDraft('a', 1, 'A')
    await writeOperationDraft('b', 2, 'B')
    const count = await clearOperationDrafts()
    expect(count).toBe(2)
    expect(await readOperationDraft('a')).toBeNull()
    expect(await readOperationDraft('b')).toBeNull()
    expect(await listOperationDrafts()).toEqual([])
    expect(mockStorage.opDraftIndex).toBeUndefined()
  })

  it('读取不存在的暂存返回 null，不抛错', async () => {
    expect(await readOperationDraft('missing')).toBeNull()
  })
})

describe('各页面的暂存接线（静态守卫）', () => {
  it('去创作写作表单、选题库输入与 AI 推荐结果均已持久化', () => {
    const workspace = read('../src/console/pages/Workspace.tsx')
    const findTopics = read('../src/console/components/topics/FindTopics.tsx')
    const topicList = read('../src/console/components/topics/TopicList.tsx')
    expect(workspace).toContain('workspace:write')
    expect(workspace).toContain('useDraftSnapshot')
    expect(workspace).toContain('workspace:lastGenerated')
    expect(findTopics).toContain('topics:recommend')
    expect(findTopics).toContain('persistDraftNow')
    expect(findTopics).toContain('沿用上次 AI 推荐')
    expect(topicList).toContain('topics:input')
    expect(topicList).toContain('换一批')
    expect(topicList).toContain('查看上次推荐')
  })

  it('文章 / 图文工作台的状态与 AI 结果、工作台自动暂存均已接线', () => {
    const article = read('../src/console/components/article/ArticleStudio.tsx')
    const imageText = read('../src/console/components/imagetext/ImageTextStudio.tsx')
    const workbench = read('../src/console/pages/ProjectWorkbench.tsx')
    expect(article).toContain('article:${project.id}:ui')
    expect(article).toContain('persistUi({ candidates')
    expect(article).toContain('persistUi({ outline')
    expect(imageText).toContain('imagetext:${project.id}:ui')
    expect(workbench).toContain('flushAutoSave')
    expect(workbench).toContain('enqueueSave')
    expect(workbench).toContain('workbench:${id}:aeo')
    expect(workbench).toContain('workbench:${id}:backfill')
    expect(workbench).toContain('key={project.id}')
    expect(workbench).toContain('已自动暂存')
  })

  it('知识库、线索、增长回填草稿与「清空操作暂存」入口齐全', () => {
    const knowledge = read('../src/console/pages/Knowledge.tsx')
    const leads = read('../src/console/components/LeadInbox.tsx')
    const growth = read('../src/console/pages/Growth.tsx')
    const backup = read('../src/console/components/BackupPanel.tsx')
    expect(knowledge).toContain('knowledge:docDraft')
    expect(knowledge).toContain('saveBrandProfile(profile)')
    expect(leads).toContain('leads:inputDraft')
    expect(growth).toContain('growth:backfill')
    expect(backup).toContain('操作暂存（未完成的操作与 AI 结果）')
    expect(backup).toContain('clearOperationDrafts')
    expect(backup).toContain('清空操作暂存')
  })
})
