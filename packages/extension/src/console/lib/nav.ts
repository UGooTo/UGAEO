import { BookOpen, LayoutDashboard, PenLine, Send, Settings2, TrendingUp } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  desc: string
}

/**
 * 控制台一级导航（v5：总控台置顶，创作移入 /workspace）
 *
 * 总控台在最上面，作为打开控制台的第一屏；其余五项沿用 v4 定稿文案。
 * 抽成独立文件方便守卫测试直接读取，也避免页面与菜单口径漂移。
 * 导航文字不加粗，保持无衬线小字（ui-labels.test.ts 锁死）。
 */
export const NAV: NavItem[] = [
  { to: '/', label: '总控台', icon: LayoutDashboard, desc: '热点、排期、项目与数据一屏掌握' },
  { to: '/workspace', label: '去创作', icon: PenLine, desc: '一句话生成内容、编辑与发布' },
  { to: '/knowledge', label: '知识库', icon: BookOpen, desc: '品牌资料、生成内容资产与资料缺口' },
  { to: '/publish', label: '发布', icon: Send, desc: '草稿、发布队列与异常处理' },
  { to: '/growth', label: '增长', icon: TrendingUp, desc: '效果、线索与复盘' },
  { to: '/settings', label: '设置', icon: Settings2, desc: '平台账号、AI 与数据' },
]
