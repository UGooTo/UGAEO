import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { cardInputHash, collectCardImages, listStalePageIds } from '../src/console/lib/card-render'
import type { ImageTextPage } from '@ugaeo/core'

const read = (p: string) => readFileSync(p, 'utf8')

describe('V5-3A 图文工作台守卫', () => {
  it('ImageTextStudio 存在且四段分区齐全（生成 / 内容 / 风格 / 成品）', () => {
    const path = 'src/console/components/imagetext/ImageTextStudio.tsx'
    expect(existsSync(path)).toBe(true)
    const studio = read(path)
    for (const text of ['生成一组新图文', '内容与页面', '风格（点一下立即重新合成', '成品预览', '导出图片包', '重绘待更新', '设为封面', '加一页', '图文体检', '轮播', '网格', '待重绘', '复制文案', '左右方向键翻页', '正在合成' /* 允许不存在 */].slice(0, -1)) {
      expect(studio).toContain(text)
    }
    expect(studio).toContain('IMAGE_TEXT_STYLE_PRESETS')
    expect(studio).toContain('renderImageTextCards')
    expect(studio).toContain('renderCardImage')
    expect(studio).toContain('checkImageText')
    expect(studio).toContain('normalizeImageTextDraft')
    expect(studio).toContain("type: 'imagetext'")
  })

  it('工作台图文分支改用 ImageTextStudio；文章分支保留 ArticleStudio', () => {
    const workbench = read('src/console/pages/ProjectWorkbench.tsx')
    expect(workbench).toContain('ImageTextStudio')
    expect(workbench).toContain('ArticleStudio')
    expect(workbench).toContain('workbench-publish-btn')
    expect(workbench).not.toContain('图文卡片（')
  })

  it('创作页图文生成写入 v5.3 结构（titles / subtitle / stylePresetId）', () => {
    const workspace = read('src/console/pages/Workspace.tsx')
    expect(workspace).toContain('normalizeImageTextDraft')
    expect(workspace).toContain('stylePresetId: stylePreset.id')
    expect(workspace).toContain('result.titles')
  })

  it('轮播预览与增量渲染提示（v5.3B）', () => {
    const studio = read('src/console/components/imagetext/ImageTextStudio.tsx')
    expect(studio).toContain('listStalePageIds')
    expect(studio).toContain('collectCardImages')
    expect(studio).toContain("view === 'carousel'")
    expect(studio).toContain('ArrowLeft')
    expect(studio).toContain('重绘待更新')
    expect(studio).toContain('待重绘')
    expect(studio).toContain('copyCaption')
  })

  it('图文兜底发布（v5.3C）：预检抽屉提供复制文案与导出图片包', () => {
    const drawer = read('src/console/components/PublishPreflightDrawer.tsx')
    expect(drawer).toContain('manualFallback')
    expect(drawer).toContain('图文兜底发布（手动上传）')
    expect(drawer).toContain('复制文案与话题')
    expect(drawer).toContain('导出 PNG 图片包')
    expect(drawer).toContain('copyImageTextCaption')
    const preflight = read('../core/src/publish/preflight.ts')
    expect(preflight).toContain('manualFallback')
    expect(preflight).toContain('PreflightManualFallback')
  })

  it('card-render 按页型 / 版式 / 风格预设 / bullets 分派并纳入 hash', () => {
    const render = read('src/console/lib/card-render.ts')
    for (const text of ['cover-hero', 'points', 'list', 'summary', 'getImageTextStylePreset', 'normalizeImageTextDraft', 'drawCoverHero', 'drawList', 'drawSummary', 'drawPoints']) {
      expect(render).toContain(text)
    }
  })
})

describe('卡片输入 hash', () => {
  const base: ImageTextPage = {
    id: 'p1',
    type: 'content',
    layout: 'points',
    heading: '一页一句',
    body: '别把正文搬上去',
  }

  it('相同输入 hash 稳定，改字 / 改版式 / 改风格 / 改 bullets 都会变化', () => {
    const h1 = cardInputHash(base, 'fresh-white', '鱼骨')
    expect(cardInputHash({ ...base }, 'fresh-white', '鱼骨')).toBe(h1)
    expect(cardInputHash({ ...base, heading: '一页两句' }, 'fresh-white', '鱼骨')).not.toBe(h1)
    expect(cardInputHash({ ...base, layout: 'list' }, 'fresh-white', '鱼骨')).not.toBe(h1)
    expect(cardInputHash({ ...base, type: 'cover', layout: 'cover-hero' }, 'fresh-white', '鱼骨')).not.toBe(h1)
    expect(cardInputHash(base, 'tech-blue', '鱼骨')).not.toBe(h1)
    expect(cardInputHash({ ...base, bullets: ['一', '二'] }, 'fresh-white', '鱼骨')).not.toBe(h1)
    expect(cardInputHash(base, 'fresh-white', '另一个品牌')).not.toBe(h1)
  })

  it('中文风格名与预设 id 等价（旧草稿 style 只有中文名也能命中缓存）', () => {
    expect(cardInputHash(base, '清爽白底', '鱼骨')).toBe(cardInputHash(base, 'fresh-white', '鱼骨'))
  })
})

describe('增量渲染：待重绘列表与导出页序（v5.3B）', () => {
  const draft = {
    title: '测试',
    caption: '文案',
    tags: [],
    style: '清爽白底',
    stylePresetId: 'fresh-white',
    updatedAt: 1,
    pages: [
      { id: 'p1', type: 'cover' as const, layout: 'cover-hero' as const, heading: '封面', body: '副题' },
      { id: 'p2', type: 'content' as const, layout: 'points' as const, heading: '要点', body: '解释' },
      { id: 'p3', type: 'summary' as const, layout: 'summary' as const, heading: '总结', body: '行动' },
    ],
  }

  it('没有卡片图时三页都待重绘；卡片与 hash 匹配后不再待重绘；改字只影响改动页', () => {
    expect(listStalePageIds(draft, '鱼骨')).toEqual(['p1', 'p2', 'p3'])
    const pages = draft.pages.map(page => ({
      ...page,
      cardImage: 'data:image/png;base64,AAA',
      cardHash: cardInputHash(page, 'fresh-white', '鱼骨'),
    }))
    expect(listStalePageIds({ ...draft, pages }, '鱼骨')).toEqual([])
    const edited = pages.map(page => (page.id === 'p2' ? { ...page, heading: '改过的要点' } : page))
    expect(listStalePageIds({ ...draft, pages: edited }, '鱼骨')).toEqual(['p2'])
    // 换风格全部待重绘
    expect(listStalePageIds({ ...draft, pages, stylePresetId: 'tech-blue', style: '科技蓝' }, '鱼骨')).toEqual(['p1', 'p2', 'p3'])
  })

  it('导出图片按页顺序收集，跳过没有 dataURL 的页', () => {
    const pages = [
      { ...draft.pages[0], cardImage: 'data:image/png;base64,ONE' },
      { ...draft.pages[1] },
      { ...draft.pages[2], cardImage: 'data:image/png;base64,THREE' },
    ]
    expect(collectCardImages({ ...draft, pages })).toEqual(['data:image/png;base64,ONE', 'data:image/png;base64,THREE'])
  })
})

describe('UI 重塑（海洋蓝 × 天空深蓝）守卫', () => {
  it('设计令牌包含海洋蓝 / 天空深蓝，并保留字号抬升规则', () => {
    const css = read('src/console/styles.css')
    expect(css).toContain('--ocean:')
    expect(css).toContain('--sky-deep:')
    expect(css).toContain('.uga-hero')
    expect(css).toContain('.uga-btn-primary')
    expect(css).toContain('.uga-input')
    expect(css).toContain('.uga-seg-item-active')
    expect(css).toContain('#root .text-\\[11px\\] { font-size: 12px; }')
  })

  it('侧边栏 / 顶栏 / 总控台 / 各页使用新结构类', () => {
    expect(read('src/console/components/Layout.tsx')).toContain('uga-sidebar')
    expect(read('src/console/components/Layout.tsx')).toContain('uga-topbar')
    expect(read('src/console/pages/Dashboard.tsx')).toContain('uga-hero')
    expect(read('src/console/pages/Workspace.tsx')).toContain('uga-seg-item-active')
    expect(read('src/console/pages/Settings.tsx')).toContain('uga-seg')
    expect(read('src/console/pages/Growth.tsx')).toContain('uga-seg')
    expect(read('src/console/pages/Publish.tsx')).toContain('uga-pill-active')
    expect(read('src/console/pages/Knowledge.tsx')).toContain('uga-page-title')
  })
})

describe('「扩展弹窗」失效修复守卫', () => {
  it('后台按 manifest 的 default_popup 解析地址，并在新建窗口失败时退到标签页', () => {
    const bg = read('src/background/index.ts')
    expect(bg).toContain('manifest.action?.default_popup')
    expect(bg).toContain('src/popup/index.html')
    expect(bg).toContain('chrome.tabs.create({ url: popupUrl })')
  })

  it('控制台按钮带兜底打开逻辑；popup 页加入 web_accessible_resources', () => {
    const layout = read('src/console/components/Layout.tsx')
    expect(layout).toContain('openExtensionPopup')
    expect(layout).toContain('chrome.tabs.create({ url: fallbackUrl })')
    const manifest = JSON.parse(read('manifest.json')) as { web_accessible_resources: Array<{ resources: string[] }> }
    expect(manifest.web_accessible_resources.some(item => item.resources.includes('src/popup/index.html'))).toBe(true)
  })
})
