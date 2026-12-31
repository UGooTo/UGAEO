/**
 * 写作模板选择器（v5.2）
 *
 * 8 个内置 + 我的模板；按类型筛选；每个模板带「本账号实测」：
 * 用 project.meta.templateId 关联已发布项目算「已用 N 次 · 平均阅读 X」，没有数据显示「暂无实测」。
 */
import { useMemo, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import {
  TEMPLATE_KIND_LABEL,
  formatCompact,
  type TemplateStat,
  type ViralTemplate,
} from '@ugaeo/core'

export interface TemplatePickerProps {
  templates: ViralTemplate[]
  stats: Record<string, TemplateStat>
  value: string
  onChange: (template: ViralTemplate | null) => void
  disabled?: boolean
}

type Filter = 'all' | 'mine' | ViralTemplate['kind']

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'title', label: '标题公式' },
  { id: 'structure', label: '结构骨架' },
  { id: 'hook', label: '开头钩子' },
  { id: 'cta', label: '结尾引导' },
  { id: 'mine', label: '我的模板' },
]

function copyText(text: string): void {
  navigator.clipboard?.writeText(text).catch(() => undefined)
}

export function TemplatePicker({ templates, stats, value, onChange, disabled }: TemplatePickerProps) {
  const [filter, setFilter] = useState<Filter>('all')
  const selected = useMemo(() => templates.find(item => item.id === value) || null, [templates, value])
  const visible = useMemo(() => {
    if (filter === 'all') return templates
    if (filter === 'mine') return templates.filter(item => item.source === 'mine')
    return templates.filter(item => item.kind === filter)
  }, [templates, filter])

  if (!templates.length) return null

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-medium">写作模板（可选）</span>
        {FILTERS.map(item => (
          <button
            key={item.id}
            type="button"
            className={`rounded-full border px-2 py-0.5 text-[10.5px] ${
              filter === item.id
                ? 'border-primary/50 bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-muted/50'
            }`}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
        {selected && (
          <button
            type="button"
            className="ml-auto text-[10.5px] text-muted-foreground hover:text-foreground"
            onClick={() => onChange(null)}
          >
            清除已选：{selected.name}
          </button>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-4 text-center text-[11px] text-muted-foreground">
          还没有我的模板：去「找选题 → 拆解我的内容」把一篇高表现文章拆成模板。
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {visible.map(template => {
            const active = template.id === value
            const stat = stats[template.id]
            return (
              <div
                key={template.id}
                role="button"
                tabIndex={disabled ? -1 : 0}
                aria-pressed={active}
                onClick={() => {
                  if (disabled) return
                  onChange(active ? null : template)
                }}
                onKeyDown={event => {
                  if (disabled) return
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onChange(active ? null : template)
                  }
                }}
                className={`group relative cursor-pointer rounded-lg border p-2.5 text-left text-[11px] transition-colors ${
                  active
                    ? 'border-emerald-600 bg-emerald-50/60'
                    : 'bg-background hover:border-emerald-300 hover:bg-muted/40'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate font-medium">{template.name}</span>
                  {template.source === 'mine' && (
                    <span className="flex-shrink-0 rounded bg-violet-50 px-1 py-0.5 text-[9.5px] text-violet-700">我的</span>
                  )}
                  {active && <Check className="h-3.5 w-3.5 flex-shrink-0 text-emerald-600" />}
                </div>
                <p className="mt-0.5 text-[10px] text-muted-foreground">{TEMPLATE_KIND_LABEL[template.kind]}</p>
                <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-muted-foreground">{template.formula}</p>
                {template.example && (
                  <p className="mt-1 line-clamp-1 text-[10px] text-muted-foreground/80">例：{template.example}</p>
                )}
                <div className="mt-1.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                  <span className="min-w-0 flex-1 truncate">
                    {stat && stat.uses > 0
                      ? `本账号实测：已用 ${stat.uses} 次${stat.avgViews !== null ? ` · 平均阅读 ${formatCompact(stat.avgViews)}` : ' · 暂无阅读'}`
                      : '本账号实测：暂无'}
                  </span>
                  <button
                    type="button"
                    title="复制公式"
                    className="flex-shrink-0 opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                    onClick={event => {
                      event.stopPropagation()
                      copyText(`${template.name}：${template.formula}${template.example ? `（例：${template.example}）` : ''}`)
                    }}
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
