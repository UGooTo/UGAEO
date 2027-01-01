/**
 * 爆款文章模板（v5.2）：8 个内置模板完整性、目录合并、实测统计与页面接入守卫
 */
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import {
  BUILTIN_VIRAL_TEMPLATES,
  TEMPLATE_KIND_LABEL,
  type ContentProject,
  type MetricSnapshotRecord,
  type ViralTemplate,
} from '@ugaeo/core'
import { mergeTemplateCatalog } from '../src/lib/viral/templates'

const read = (path: string) => readFileSync(path, 'utf8')

function mine(id: string, updatedAt: number, extra: Partial<ViralTemplate> = {}): ViralTemplate {
  return {
    id,
    kind: 'structure',
    name: `我的模板 ${id}`,
    formula: '开头 {痛点} → 3 个要点 → 结尾 {引导}',
    platforms: [],
    source: 'mine',
    createdAt: 1,
    updatedAt,
    ...extra,
  }
}

function project(id: string, templateId: string): ContentProject {
  return {
    id,
    schemaVersion: 1,
    type: 'article',
    version: 1,
    title: `文章 ${id}`,
    tags: [],
    master: { markdown: '## 一\n\n正文' },
    knowledgeRefs: [],
    status: 'published',
    variants: {},
    meta: { templateId },
    createdAt: 1,
    updatedAt: 1,
  }
}

const snapshot = (projectId: string, views: number): MetricSnapshotRecord => ({
  id: `s-${projectId}`,
  projectId,
  platform: 'zhihu',
  at: 100,
  views,
  source: 'manual',
})

describe('内置爆款文章模板', () => {
  it('恰好 8 个：3 标题公式 + 3 结构骨架 + 1 钩子 + 1 CTA', () => {
    expect(BUILTIN_VIRAL_TEMPLATES).toHaveLength(8)
    const count = (kind: ViralTemplate['kind']) => BUILTIN_VIRAL_TEMPLATES.filter(item => item.kind === kind).length
    expect(count('title')).toBe(3)
    expect(count('structure')).toBe(3)
    expect(count('hook')).toBe(1)
    expect(count('cta')).toBe(1)
  })

  it('id 唯一、以 builtin- 开头、source=builtin，名称与公式非空', () => {
    const ids = BUILTIN_VIRAL_TEMPLATES.map(item => item.id)
    expect(new Set(ids).size).toBe(8)
    for (const template of BUILTIN_VIRAL_TEMPLATES) {
      expect(template.id.startsWith('builtin-')).toBe(true)
      expect(template.source).toBe('builtin')
      expect(template.name.trim().length).toBeGreaterThan(0)
      expect(template.formula.trim().length).toBeGreaterThan(0)
      expect(TEMPLATE_KIND_LABEL[template.kind].length).toBeGreaterThan(0)
    }
  })

  it('模板 id 与方案一致（t1–t8）', () => {
    expect(BUILTIN_VIRAL_TEMPLATES.map(item => item.id)).toEqual([
      'builtin-t1',
      'builtin-t2',
      'builtin-t3',
      'builtin-t4',
      'builtin-t5',
      'builtin-t6',
      'builtin-t7',
      'builtin-t8',
    ])
  })
})

describe('模板目录合并（内置 + 我的）', () => {
  it('内置在前，我的模板按更新时间倒序，并附带本账号实测', () => {
    const catalog = mergeTemplateCatalog(
      [mine('mine-old', 100), mine('mine-new', 200)],
      [project('p1', 'builtin-t4'), project('p2', 'builtin-t4'), project('p3', 'mine-new')],
      [snapshot('p1', 1000), snapshot('p2', 3000), snapshot('p3', 500)],
      []
    )
    expect(catalog.builtin).toHaveLength(8)
    expect(catalog.all).toHaveLength(10)
    expect(catalog.all.slice(0, 8).every(item => item.source === 'builtin')).toBe(true)
    expect(catalog.mine.map(item => item.id)).toEqual(['mine-new', 'mine-old'])
    expect(catalog.stats['builtin-t4']).toEqual({ uses: 2, published: 2, avgViews: 2000, avgLeads: 0 })
    expect(catalog.stats['mine-new']).toEqual({ uses: 1, published: 1, avgViews: 500, avgLeads: 0 })
    expect(catalog.stats['builtin-t1']).toBeUndefined()
  })

  it('没有我的模板时目录仍可用（8 个内置）', () => {
    const catalog = mergeTemplateCatalog([], [], [], [])
    expect(catalog.all).toHaveLength(8)
    expect(catalog.stats).toEqual({})
  })
})

describe('写作表单 / 工作台 / 增长页接入守卫（V5-2 模板 + 潜力自检）', () => {
  const workspace = read('src/console/pages/Workspace.tsx')
  const workbench = read('src/console/pages/ProjectWorkbench.tsx')
  const growth = read('src/console/pages/Growth.tsx')
  const picker = read('src/console/components/TemplatePicker.tsx')
  const card = read('src/console/components/PotentialCheckCard.tsx')

  it('写作表单有目标平台、篇幅、模板选择与生成前潜力自检', () => {
    expect(workspace).toContain('WRITE_PLATFORMS')
    expect(workspace).toContain('ARTICLE_LENGTH_OPTIONS')
    expect(workspace).toContain('TemplatePicker')
    expect(workspace).toContain('PotentialCheckCard')
    expect(workspace).toContain('checkPotential')
    expect(workspace).toContain('titles: true')
    expect(workspace).toContain('loadTemplateCatalog')
    expect(workspace).toContain('loadPotentialHistory')
  })

  it('生成时写入模板快照、平台、篇幅与潜力自检，并回写选题', () => {
    expect(workspace).toContain('meta.templateId = template.id')
    expect(workspace).toContain('meta.templateSnapshot')
    expect(workspace).toContain('meta.candidateTitles = result.titles')
    expect(workspace).toContain('potentialCheck')
    expect(workspace).toContain('potential: { level: potential.level, score: potential.score, at: potential.checkedAt }')
    // 生成 payload 必须把模板公式、热点、平台、篇幅带给后台
    expect(workspace).toContain('formula: template.formula')
    expect(workspace).toContain('length,')
    expect(workspace).toContain('...(hotContext ? { hotContext } : {})')
  })

  it('工作台文章分支有实时潜力自检与「保存本次自检」', () => {
    expect(workbench).toContain('checkPotential')
    expect(workbench).toContain('PotentialCheckCard')
    expect(workbench).toContain('保存本次自检')
    expect(workbench).toContain("project.type === 'article' && potential")
    expect(workbench).toContain('project-title-input')
    expect(workbench).toContain('loadPotentialHistory')
    expect(workbench).toContain('TitleCandidates')
    expect(workbench).toContain('candidateTitles')
    expect(workbench).toContain('appliedTemplateName')
    expect(existsSync('src/console/components/article/TitleCandidates.tsx')).toBe(true)
  })

  it('增长页校准卡接入真实样本，不再写死 n = 0 / 10', () => {
    expect(growth).toContain('buildCalibrationSamples')
    expect(growth).toContain('evaluateCalibration')
    expect(growth).toContain('calibration.sampleCount')
    expect(growth).toContain('calibration.spearman')
    expect(growth).not.toContain('样本 n = 0 / 10')
    expect(growth).not.toContain('V5-2 接入评分')
  })

  it('模板选择器展示实测与「我的」标记，自检卡分数默认折叠', () => {
    expect(picker).toContain('本账号实测')
    expect(picker).toContain('我的模板')
    expect(picker).toContain('暂无')
    expect(picker).toContain('复制公式')
    expect(picker).toContain('TEMPLATE_KIND_LABEL')
    expect(picker).toContain('formatCompact')
    expect(card).toContain('看评分细节')
    expect(card).toContain('可以这样改')
    expect(card).toContain('纯本地规则体检')
    expect(card).toContain('POTENTIAL_LEVEL_LABEL')
    expect(card).toContain('POTENTIAL_WEIGHTS')
  })

  it('一级导航不新增模板 / 潜力 / 热点入口（一个概念一个家）', () => {
    const nav = read('src/console/lib/nav.ts')
    const labels = [...nav.matchAll(/label: '([^']+)'/g)].map(match => match[1])
    expect(labels).toEqual(['总控台', '去创作', '知识库', '发布', '增长', '设置'])
  })
})
