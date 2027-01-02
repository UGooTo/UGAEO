/**
 * 控制台与弹窗 UI 细节修复守卫（2027-01-03）
 *
 * - 弹窗「控制台」入口要明显但不突兀（浅蓝胶囊 + 箭头）
 * - 固定高度下拉（h-7 / h-8）去掉上下大内边距，修复文字被裁切 / 错位
 * - 总控台「今日热点」右下角加「更多热点」跳转热点雷达
 * - 文章编辑器加 Markdown 快捷工具栏
 * - 文案与品牌名更新
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

describe('下拉框文字错位修复', () => {
  it('固定高度 select 去掉上下内边距', () => {
    const css = read('../src/console/styles.css')
    expect(css).toContain('select.uga-input.h-7')
    expect(css).toContain('select.uga-input.h-8')
    expect(css).toContain('padding-top: 0;')
    expect(css).toContain('padding-bottom: 0;')
  })
})

describe('弹窗「控制台」入口更明显', () => {
  const home = read('../src/popup/pages/HomeNew.tsx')
  it('做成浅蓝胶囊按钮 + 箭头，保留其他导航轻量样式', () => {
    expect(home).toContain('打开 WEB 控制台（多平台创作与分发工作台）')
    expect(home).toContain('bg-primary/10')
    expect(home).toContain('ArrowUpRight')
    expect(home).toContain('font-semibold')
  })
})

describe('总控台今日热点「更多热点」', () => {
  const dashboard = read('../src/console/pages/Dashboard.tsx')
  it('热点卡片右下角跳到找选题（热点雷达）', () => {
    expect(dashboard).toContain('更多热点')
    expect(dashboard).toContain("navigate('/workspace?tab=topics')")
  })
})

describe('文章编辑器 Markdown 快捷工具栏', () => {
  const studio = read('../src/console/components/article/ArticleStudio.tsx')
  it('支持加粗 / 斜体 / 删除线 / 标题 / 引用 / 列表 / 分割线 / 链接 / 图片 / 代码 / 表格', () => {
    for (const action of ['bold', 'italic', 'strike', 'h1', 'h2', 'h3', 'quote', 'ul', 'ol', 'hr', 'link', 'image', 'code', 'table']) {
      expect(studio).toContain(`action: '${action}'`)
    }
    expect(studio).toContain('applyMarkdown')
    expect(studio).toContain('textareaRef')
    expect(studio).toContain('setSelectionRange')
  })
})

describe('文案与品牌名', () => {
  it('去创作底部说明、侧边栏品牌名按定稿文案', () => {
    const workspace = read('../src/console/pages/Workspace.tsx')
    const layout = read('../src/console/components/Layout.tsx')
    expect(workspace).toContain('生成只引用你选择的知识库资料（最相关 3–6 段）；没有资料也能直接写。保存后自动进入知识库「生成内容资产」。')
    expect(layout).toContain('UG·AEO鱼骨器')
    expect(layout).toContain('多平台创作分发递归增长链')
  })
})
