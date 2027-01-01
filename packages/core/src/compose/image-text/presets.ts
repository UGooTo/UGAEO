/**
 * 爆款图文风格预设（v5.3）
 *
 * 6 套确定性 Canvas 风格：每套给一组固定 tokens（背景、主色、文字色、徽标、进度点、装饰），
 * 切换风格只重合成卡片，不需要重新调 AI，也不依赖远程字体（只用系统字体栈）。
 */

export type ImageTextPageType = 'cover' | 'content' | 'summary'
export type ImageTextLayout = 'cover-hero' | 'points' | 'list' | 'summary'

export const IMAGE_TEXT_PAGE_TYPES: ImageTextPageType[] = ['cover', 'content', 'summary']
export const IMAGE_TEXT_LAYOUTS: ImageTextLayout[] = ['cover-hero', 'points', 'list', 'summary']

export const IMAGE_TEXT_PAGE_TYPE_LABEL: Record<ImageTextPageType, string> = {
  cover: '封面',
  content: '内容',
  summary: '总结',
}

export const IMAGE_TEXT_LAYOUT_LABEL: Record<ImageTextLayout, string> = {
  'cover-hero': '封面主视觉',
  points: '要点卡',
  list: '清单卡',
  summary: '总结卡',
}

export type StyleDecor = 'none' | 'rings' | 'grid' | 'dots' | 'blob'

export interface ImageTextStyleTokens {
  /** 预设 id，写入 draft.stylePresetId / 卡片 hash */
  id: string
  /** 中文名（与历史 draft.style 同名，保证旧数据可直接匹配） */
  name: string
  description: string
  background:
    | { type: 'solid'; from: string; to: string }
    | { type: 'gradient'; from: string; to: string; angle?: number }
  accent: string
  accentSoft: string
  title: string
  body: string
  muted: string
  badgeBg: string
  badgeText: string
  markerBg: string
  markerText: string
  /** 深色底：允许叠加白色高光 / 更重的遮罩 */
  dark: boolean
  decor: StyleDecor
  decorColor: string
  headingFont: string
  bodyFont: string
}

const FONT_STACK = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Source Han Sans SC", sans-serif'

export const IMAGE_TEXT_STYLE_PRESETS: ImageTextStyleTokens[] = [
  {
    id: 'fresh-white',
    name: '清爽白底',
    description: '海洋蓝点缀，信息优先，最像大厂海报',
    background: { type: 'solid', from: '#f8fbff', to: '#e9f2fc' },
    accent: '#0b7fd6',
    accentSoft: '#dbeafe',
    title: '#0b2545',
    body: '#3f5670',
    muted: '#7c93ab',
    badgeBg: '#e3f0fe',
    badgeText: '#0b5fa8',
    markerBg: '#0b7fd6',
    markerText: '#ffffff',
    dark: false,
    decor: 'rings',
    decorColor: 'rgba(11, 127, 214, 0.14)',
    headingFont: FONT_STACK,
    bodyFont: FONT_STACK,
  },
  {
    id: 'warm-journal',
    name: '暖色手账',
    description: '米纸质感 + 暖棕文字，适合经验分享与生活向',
    background: { type: 'solid', from: '#fbf4e8', to: '#f4e6d2' },
    accent: '#c26a3a',
    accentSoft: '#f6e2cd',
    title: '#3d2a1c',
    body: '#6b5443',
    muted: '#a58a74',
    badgeBg: '#f2ddc8',
    badgeText: '#8a4b25',
    markerBg: '#c26a3a',
    markerText: '#ffffff',
    dark: false,
    decor: 'dots',
    decorColor: 'rgba(194, 106, 58, 0.16)',
    headingFont: FONT_STACK,
    bodyFont: FONT_STACK,
  },
  {
    id: 'dark-magazine',
    name: '深色杂志',
    description: '深夜蓝黑 + 冰蓝高光，高级感与观点感强',
    background: { type: 'gradient', from: '#0b1220', to: '#1c2a3f', angle: 150 },
    accent: '#7dd3fc',
    accentSoft: '#14324f',
    title: '#f8fafc',
    body: '#c6d3e2',
    muted: '#8ea2ba',
    badgeBg: '#143150',
    badgeText: '#bae6fd',
    markerBg: '#38bdf8',
    markerText: '#06203f',
    dark: true,
    decor: 'rings',
    decorColor: 'rgba(125, 211, 252, 0.16)',
    headingFont: FONT_STACK,
    bodyFont: FONT_STACK,
  },
  {
    id: 'minimal-chart',
    name: '简约图表',
    description: '白底细线网格 + 青蓝标注，适合清单与数据',
    background: { type: 'solid', from: '#ffffff', to: '#f1f7fb' },
    accent: '#0e7490',
    accentSoft: '#dff3f8',
    title: '#0f2233',
    body: '#46596b',
    muted: '#8aa0b2',
    badgeBg: '#e2f4f8',
    badgeText: '#0c5c72',
    markerBg: '#0e7490',
    markerText: '#ffffff',
    dark: false,
    decor: 'grid',
    decorColor: 'rgba(14, 116, 144, 0.12)',
    headingFont: FONT_STACK,
    bodyFont: FONT_STACK,
  },
  {
    id: 'mint-note',
    name: '薄荷便签',
    description: '清爽薄荷绿 + 深绿文字，适合干货与技巧',
    background: { type: 'solid', from: '#f2fbf7', to: '#e2f6ec' },
    accent: '#0f9d76',
    accentSoft: '#d3f0e2',
    title: '#0f3a2d',
    body: '#3f6a5b',
    muted: '#83ada0',
    badgeBg: '#d5f1e3',
    badgeText: '#0b6b52',
    markerBg: '#12b886',
    markerText: '#ffffff',
    dark: false,
    decor: 'dots',
    decorColor: 'rgba(18, 184, 134, 0.16)',
    headingFont: FONT_STACK,
    bodyFont: FONT_STACK,
  },
  {
    id: 'tech-blue',
    name: '科技蓝',
    description: '天空深蓝到海洋蓝渐变，品牌感最强',
    background: { type: 'gradient', from: '#0b2545', to: '#0b7fd6', angle: 140 },
    accent: '#7dd3fc',
    accentSoft: '#103a66',
    title: '#ffffff',
    body: '#dbeafe',
    muted: '#9dc0e6',
    badgeBg: '#123b6d',
    badgeText: '#bae6fd',
    markerBg: '#38bdf8',
    markerText: '#06203f',
    dark: true,
    decor: 'grid',
    decorColor: 'rgba(125, 211, 252, 0.18)',
    headingFont: FONT_STACK,
    bodyFont: FONT_STACK,
  },
]

export function getImageTextStylePreset(idOrName?: string): ImageTextStyleTokens {
  const key = (idOrName || '').trim()
  if (key) {
    const found = IMAGE_TEXT_STYLE_PRESETS.find(item => item.id === key || item.name === key)
    if (found) return found
  }
  return IMAGE_TEXT_STYLE_PRESETS[0]
}

/** 名称 → 预设 id（旧数据只存了中文 style） */
export function resolveStylePresetId(idOrName?: string): string {
  return getImageTextStylePreset(idOrName).id
}
