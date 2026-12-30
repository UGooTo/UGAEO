/**
 * 内容项目服务（M1 基础 CRUD；发布/预检/关联任务在后续里程碑补齐）
 */
import { createNextVersion, createProject, type ContentProject } from '@ugaeo/core'
import { deleteProject, getProject, listProjects, putProject } from '../db/projects'

export { listProjects, getProject }

export async function saveProject(project: ContentProject): Promise<ContentProject> {
  const next = { ...project, updatedAt: Date.now() }
  await putProject(next)
  return next
}

export async function newProject(
  input: Parameters<typeof createProject>[0]
): Promise<ContentProject> {
  const project = createProject(input)
  await putProject(project)
  return project
}

export async function nextVersion(parent: ContentProject): Promise<ContentProject> {
  const project = createNextVersion(parent)
  await putProject(project)
  return project
}

export async function removeProject(id: string): Promise<void> {
  await deleteProject(id)
}
