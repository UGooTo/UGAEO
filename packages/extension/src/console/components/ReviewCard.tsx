import type { Review, ReviewAction } from '@ugaeo/core'
import { CheckCircle2, Circle, Sparkles } from 'lucide-react'
import { formatDate } from '../lib/format'

const ACTION_LABEL: Record<ReviewAction['type'], string> = {
  create_next: '出一版',
  adjust_presets: '调平台分组',
  experiment_title: '换标题角度',
  add_knowledge: '补资料',
  fix_platform: '修平台问题',
  text: '建议',
}

export function ReviewCard({
  review,
  busy,
  onAction,
}: {
  review: Review
  busy?: boolean
  onAction: (action: ReviewAction) => void
}) {
  const kpi = review.kpi || {}
  return (
    <section className="uga-card space-y-3 p-5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-medium">
          <Sparkles className="h-4 w-4" /> 周复盘
        </h2>
        <span className="text-[11px] text-muted-foreground">{formatDate(review.createdAt)}</span>
        <span className="ml-auto text-[11px] text-muted-foreground">
          阅读 {kpi.views ?? 0} · 有效询盘 {kpi.qualified ?? 0} · 成交 {kpi.won ?? 0}
        </span>
      </div>
      {review.aiSummary && <p className="whitespace-pre-wrap text-[12px] leading-relaxed">{review.aiSummary}</p>}
      {review.findings.length > 0 && (
        <ul className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
          {review.findings.map((finding, index) => (
            <li key={index}>· {finding}</li>
          ))}
        </ul>
      )}
      {review.actions.length > 0 && (
        <div className="space-y-1.5">
          <p className="font-medium">下一步动作</p>
          {review.actions.map(action => (
            <div key={action.id} className="flex items-start gap-2 rounded-lg border p-2.5">
              {action.done ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-emerald-600" />
              ) : (
                <Circle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  <span className="mr-1.5 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                    {ACTION_LABEL[action.type] || '建议'}
                  </span>
                  {action.title}
                </p>
                {action.reason && <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{action.reason}</p>}
              </div>
              <button
                className="uga-btn-secondary flex-shrink-0 px-2 py-1 text-[11px]"
                disabled={busy || action.done}
                onClick={() => onAction(action)}
              >
                {action.done ? '已完成' : action.type === 'text' ? '标为已读' : '执行'}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
