/**
 * 潜力自检卡片（v5.2）
 *
 * 主界面只展示：高 / 中 / 低 + 一句结论 + 最多 3 条改法；分数与五维进度条折叠在「看评分细节」。
 * 定位是发布前体检——帮用户改得更好，不承诺流量。
 */
import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Gauge, Lightbulb } from 'lucide-react'
import {
  POTENTIAL_DIMENSION_LABEL,
  POTENTIAL_LEVEL_LABEL,
  POTENTIAL_WEIGHTS,
  type PotentialAction,
  type PotentialCheck,
  type PotentialDimension,
} from '@ugaeo/core'

const DIMENSION_ORDER: PotentialDimension[] = ['hot', 'platform', 'title', 'structure', 'history']

const LEVEL_STYLE: Record<PotentialCheck['level'], { badge: string; bar: string }> = {
  high: { badge: 'border-emerald-200 bg-emerald-50 text-emerald-700', bar: 'bg-emerald-500' },
  medium: { badge: 'border-amber-200 bg-amber-50 text-amber-700', bar: 'bg-amber-500' },
  low: { badge: 'border-rose-200 bg-rose-50 text-rose-700', bar: 'bg-rose-400' },
}

const ACTION_LABEL: Record<PotentialAction, string> = {
  'rewrite-title': '去改标题',
  'switch-platform': '换个平台',
  'add-hot': '去借热点',
  'use-template': '套模板',
}

export interface PotentialCheckCardProps {
  check: PotentialCheck
  onAction?: (action: PotentialAction) => void
  footer?: ReactNode
  defaultOpen?: boolean
}

export function PotentialCheckCard({ check, onAction, footer, defaultOpen = false }: PotentialCheckCardProps) {
  const [open, setOpen] = useState(defaultOpen)
  const style = LEVEL_STYLE[check.level]

  return (
    <section className="uga-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <span className="uga-icon-tile h-7 w-7 rounded-lg"><Gauge className="h-3.5 w-3.5" /></span> 潜力自检
        </h2>
        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${style.badge}`}>
          {POTENTIAL_LEVEL_LABEL[check.level]}
        </span>
      </div>

      <p className="mt-2 text-[11.5px] leading-relaxed">{check.summary}</p>

      {check.reasons.length > 0 && (
        <ul className="mt-2 space-y-1 text-[11px] text-muted-foreground">
          {check.reasons.slice(0, 3).map(reason => (
            <li key={reason} className="flex items-start gap-1.5">
              <span className="text-emerald-600">+</span>
              <span className="min-w-0 flex-1 leading-relaxed">{reason}</span>
            </li>
          ))}
        </ul>
      )}

      {check.suggestions.length > 0 && (
        <div className="mt-2.5 space-y-1.5 border-t pt-2.5">
          <p className="flex items-center gap-1 text-[11px] font-medium">
            <Lightbulb className="h-3 w-3 text-amber-500" /> 可以这样改
          </p>
          {check.suggestions.slice(0, 3).map((suggestion, index) => (
            <div key={`${index}-${suggestion.text}`} className="flex items-start gap-1.5 text-[11px]">
              <span className="min-w-0 flex-1 leading-relaxed text-muted-foreground">{suggestion.text}</span>
              {suggestion.action && onAction && (
                <button
                  type="button"
                  className="flex-shrink-0 text-primary hover:underline"
                  onClick={() => onAction(suggestion.action as PotentialAction)}
                >
                  {ACTION_LABEL[suggestion.action]}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        className="mt-2.5 flex items-center gap-1 text-[10.5px] text-muted-foreground hover:text-foreground"
        onClick={() => setOpen(value => !value)}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        看评分细节（{check.score} 分）
      </button>

      {open && (
        <div className="mt-2 space-y-2 border-t pt-2 text-[11px]">
          {DIMENSION_ORDER.map(dim => {
            const value = check.dimensions[dim]
            const max = POTENTIAL_WEIGHTS[dim]
            return (
              <div key={dim}>
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-muted-foreground">{POTENTIAL_DIMENSION_LABEL[dim]}</span>
                  <span className="tabular-nums">
                    {value} / {max}
                  </span>
                </div>
                <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full ${style.bar}`}
                    style={{ width: `${Math.max(0, Math.min(100, Math.round((value / max) * 100)))}%` }}
                  />
                </div>
              </div>
            )
          })}
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            权重：热点 {POTENTIAL_WEIGHTS.hot} / 平台 {POTENTIAL_WEIGHTS.platform} / 标题 {POTENTIAL_WEIGHTS.title} / 结构{' '}
            {POTENTIAL_WEIGHTS.structure} / 历史 {POTENTIAL_WEIGHTS.history}。纯本地规则体检，不调用 AI，也不承诺流量。
          </p>
        </div>
      )}

      {footer}
    </section>
  )
}
