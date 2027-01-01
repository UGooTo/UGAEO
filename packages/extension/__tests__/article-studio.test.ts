/**
 * V5-2 编辑 v1：配图资产操作、发布前解析、页面接入守卫
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { ContentProject } from '@ugaeo/core'
import { buildArticleFromProject } from '../src/lib/content/article-builder'
import {
  addAsset,
  appendAssetToMarkdown,
  coverAssetOf,
  removeAsset,
  setCoverAsset,
} from '../src/lib/article/assets'

const read = (path: string) => readFileSync(path, 'utf8')

function project(extra: Partial<ContentProject> = {}): ContentProject {
  return {
    id: 'p1',
    schemaVersion: 1,
    type: 'article',
    version: 1,
    title: '标题',
    summary: '摘要',
    tags: ['标签'],
    master: { markdown: '## 一\n\n正文' },
    knowledgeRefs: [],
    status: 'draft',
    variants: {},
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  }
}

const PNG = 'data:image/png;base64,QUFB'

describe('配图资产操作', () => {
  it('addAsset 写入 master.assets 并返回资产；appendAssetToMarkdown 追加短链', () => {
    const { project: next, asset } = addAsset(project(), { dataUrl: PNG, prompt: '封面画面' }, 1000)
    expect(asset.id).toBeTruthy()
    expect(asset.kind).toBe('inline')
    expect(asset.prompt).toBe('封面画面')
    expect(next.master.assets).toHaveLength(1)
    const markdown = appendAssetToMarkdown(next.master.markdown || '', asset.id, '配图')
    expect(markdown).toContain(`![配图](ugaeo-asset://${asset.id})`)
    expect(markdown.startsWith('## 一')).toBe(true)
    // 空正文也能追加
    expect(appendAssetToMarkdown('', 'x1')).toBe('![配图](ugaeo-asset://x1)')
  })

  it('setCoverAsset 设为封面并把旧封面降回 inline；removeAsset 清掉封面引用', () => {
    let current = project()
    current = addAsset(current, { dataUrl: PNG }).project
    const a1 = current.master.assets![0]
    current = addAsset(current, { dataUrl: 'data:image/png;base64,QkJC' }).project
    const a2 = current.master.assets![1]

    current = setCoverAsset(current, a1.id)
    expect(coverAssetOf(current)?.id).toBe(a1.id)
    expect((current.meta as Record<string, unknown>).coverAssetId).toBe(a1.id)

    current = setCoverAsset(current, a2.id)
    expect(current.master.assets!.find(item => item.id === a1.id)!.kind).toBe('inline')
    expect(current.master.assets!.find(item => item.id === a2.id)!.kind).toBe('cover')
    expect(coverAssetOf(current)?.id).toBe(a2.id)

    current = removeAsset(current, a2.id)
    expect(current.master.assets).toHaveLength(1)
    expect((current.meta as Record<string, unknown>).coverAssetId).toBeUndefined()
    expect(coverAssetOf(current)).toBeUndefined()
  })
})

describe('发布前解析配图（buildArticleFromProject）', () => {
  it('正文 ugaeo-asset:// 短链解析成 dataURL，封面从 coverAssetId 取', () => {
    let current = project({ master: { markdown: '## 一\n\n![图](ugaeo-asset://a1)' } })
    const added = addAsset(current, { dataUrl: PNG })
    current = added.project
    const assetId = added.asset.id
    current = {
      ...current,
      master: {
        ...current.master,
        markdown: current.master.markdown!.replace('ugaeo-asset://a1', `ugaeo-asset://${assetId}`),
      },
    }
    current = setCoverAsset(current, assetId)
    const article = buildArticleFromProject(current)
    expect(article.markdown).toContain(`![图](${PNG})`)
    expect(article.markdown).not.toContain('ugaeo-asset://')
    expect(article.cover).toBe(PNG)
  })

  it('旧项目没有 assets 时正文与封面保持原样', () => {
    const article = buildArticleFromProject(project({ master: { markdown: '## 一\n\n正文', cover: 'https://x/cover.png' } }))
    expect(article.markdown).toBe('## 一\n\n正文')
    expect(article.cover).toBe('https://x/cover.png')
  })
})

describe('V5-2 编辑 v1 页面接入守卫', () => {
  const studio = read('src/console/components/article/ArticleStudio.tsx')
  const workbench = read('src/console/pages/ProjectWorkbench.tsx')
  const workspace = read('src/console/pages/Workspace.tsx')

  it('工作台文章分支使用 ArticleStudio，容器放宽到 1360px', () => {
    expect(workbench).toContain("import { ArticleStudio } from '../components/article/ArticleStudio'")
    expect(workbench).toContain('<ArticleStudio')
    expect(workbench).toContain('onPersist={persistProject}')
    expect(workbench).toContain('max-w-[1360px]')
    expect(workbench).not.toContain('className="uga-input min-h-[460px] font-mono text-[12px] leading-relaxed"')
  })

  it('ArticleStudio 包含 v1 工具栏全部能力（改写 / 出稿 / 标题 / 摘要 / 标签 / 配图 / 大纲 / 撤销）', () => {
    expect(studio).toContain('改写 ▾')
    expect(studio).toContain('AI 出稿')
    expect(studio).toContain('换一批标题')
    expect(studio).toContain('AI 摘要')
    expect(studio).toContain('AI 标签')
    expect(studio).toContain('先看大纲')
    expect(studio).toContain('按大纲重写正文')
    expect(studio).toContain('撤销 AI 操作')
    for (const task of ["type: 'rewrite'", "type: 'chat'", "type: 'draft'", "type: 'title'", "type: 'summary'", "type: 'tags'", "type: 'image'", "type: 'articleOutline'", "type: 'illustrated'"]) {
      expect(studio).toContain(task)
    }
  })

  it('ArticleStudio 做双栏预览、配图短链、快照与偏好样本', () => {
    expect(studio).toContain('xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]')
    expect(studio).toContain('renderMarkdown(resolveAssets(')
    expect(studio).toContain('pushRevision(')
    expect(studio).toContain('undoLastRevision(')
    expect(studio).toContain('recordPreferenceSample(')
    expect(studio).toContain('fileToDataUrl(')
    expect(studio).toContain('appendAssetToMarkdown(')
    expect(studio).toContain('setCoverAsset(')
    expect(studio).toContain('resolveAssets')
  })

  it('对外命名保留「爆款文章 / 爆款图文」', () => {
    expect(workspace).toContain("label: '爆款文章'")
    expect(workspace).toContain("label: '爆款图文'")
    expect(workspace).toContain('生成爆款文章')
    expect(workspace).toContain('生成爆款图文')
  })
})
