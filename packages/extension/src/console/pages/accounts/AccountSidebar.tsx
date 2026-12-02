import { FileText, HelpCircle, Inbox, Newspaper, Package, Plus, Video } from 'lucide-react'
import { ACCOUNT_CATEGORY_LABEL, type AccountCategory, type CategoryCounts } from '@ugaeo/core'

export type SidebarKey = 'all' | 'pending' | AccountCategory

const ORDER: AccountCategory[] = ['graphic', 'news', 'video', 'manual', 'tool']

const ICON: Record<AccountCategory, typeof FileText> = {
  graphic: FileText,
  news: Newspaper,
  video: Video,
  manual: HelpCircle,
  tool: Package,
}

/**
 * 账号目录
 *
 * 按**内容形态**分目录（图文 / 资讯 / 词条 / 工具），不按「机器怎么发」分。
 * 能力（L1/L2/L3）只做列表里的徽标 —— 同一个平台既是图文又能直发，
 * 拿能力当目录会让人找不到东西。
 */
export function AccountSidebar({
  value,
  counts,
  onChange,
}: {
  value: SidebarKey
  counts: CategoryCounts
  onChange: (next: SidebarKey) => void
}) {
  const item = (key: SidebarKey, label: string, count: number, Icon?: typeof FileText) => {
    const active = value === key
    return (
      <button
        key={key}
        onClick={() => onChange(key)}
        className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
          active
            ? 'bg-primary/10 font-medium text-primary'
            : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
        }`}
      >
        {Icon ? <Icon className="h-3.5 w-3.5 flex-shrink-0" /> : <Inbox className="h-3.5 w-3.5 flex-shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className={`tabular-nums ${active ? 'text-primary' : 'text-muted-foreground/70'}`}>{count}</span>
      </button>
    )
  }

  return (
    <aside className="w-[196px] flex-shrink-0">
      <div className="sticky top-0 space-y-4">
        <div className="space-y-0.5">
          {item('all', '全部账号', counts.all)}
          <button
            onClick={() => onChange('pending')}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
              value === 'pending'
                ? 'bg-red-50 font-medium text-red-600 dark:bg-red-950/30 dark:text-red-400'
                : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${counts.pending > 0 ? 'bg-red-500' : 'bg-slate-300'}`}
            />
            <span className="min-w-0 flex-1 truncate">待处理</span>
            <span
              className={`tabular-nums ${
                counts.pending > 0 ? 'font-medium text-red-600 dark:text-red-400' : 'text-muted-foreground/60'
              }`}
            >
              {counts.pending}
            </span>
          </button>
        </div>

        <div>
          <p className="mb-1 px-2.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/70">
            内容形态
          </p>
          <div className="space-y-0.5">
            {ORDER.filter(k => counts[k] > 0 || k === 'graphic').map(k =>
              item(k, ACCOUNT_CATEGORY_LABEL[k], counts[k], ICON[k]),
            )}
          </div>
        </div>

        <a
          href="https://github.com/UGooTo/UGAEO/issues/new"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1.5 rounded-lg border border-dashed px-2.5 py-1.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
        >
          <Plus className="h-3 w-3" />
          申请接入新平台
        </a>
      </div>
    </aside>
  )
}
