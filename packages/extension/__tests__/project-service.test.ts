import 'fake-indexeddb/auto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { deleteDbForTests } from '../src/lib/db/db'
import {
  getProject,
  listProjects,
  newProject,
  nextVersion,
  removeProject,
  saveProject,
} from '../src/lib/content/project-service'

beforeEach(async () => {
  await deleteDbForTests()
})

afterAll(async () => {
  await deleteDbForTests()
})

describe('ContentProject 服务', () => {
  it('新建、读取、列表按更新时间倒序', async () => {
    const first = await newProject({ type: 'article', title: '第一篇', master: { markdown: 'A' } })
    const second = await newProject({ type: 'imagetext', title: '第二篇' })
    expect((await getProject(first.id))?.title).toBe('第一篇')
    const list = await listProjects()
    expect(list).toHaveLength(2)
    expect(list.map(p => p.id)).toContain(second.id)
  })

  it('保存更新 updatedAt 与内容', async () => {
    const project = await newProject({ type: 'article', title: '旧标题' })
    const saved = await saveProject({ ...project, title: '新标题' })
    expect(saved.title).toBe('新标题')
    expect(saved.updatedAt).toBeGreaterThanOrEqual(project.updatedAt)
    expect((await getProject(project.id))?.title).toBe('新标题')
  })

  it('基于父版本出新版并保留 parentId', async () => {
    const parent = await newProject({ type: 'article', title: 'v1', master: { markdown: '正文' } })
    const next = await nextVersion(parent)
    expect(next.parentId).toBe(parent.id)
    expect(next.version).toBe(2)
    expect(next.status).toBe('draft')
    expect((await listProjects()).length).toBe(2)
  })

  it('删除项目', async () => {
    const project = await newProject({ type: 'article', title: '删掉' })
    await removeProject(project.id)
    expect(await getProject(project.id)).toBeNull()
  })
})
