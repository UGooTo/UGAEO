/**
 * AI 标题候选（v5.2）：生成文章时一并拿到的 3 个候选标题
 *
 * 每个候选显示「标题力」分（0–100，复用潜力自检的标题子规则），点选即替换当前标题。
 * 候选只来自生成那一刻，换一批标题等后续版本再接。
 */
import { scoreTitleStrength } from '@ugaeo/core'

export interface TitleCandidatesProps {
  titles: string[]
  current: string
  onPick: (title: string) => void
}

export function TitleCandidates({ titles, current, onPick }: TitleCandidatesProps) {
  if (!titles.length) return null
  return (
    <div className="rounded-lg border bg-muted/20 p-2.5 text-[11px]">
      <p className="mb-1.5 text-[10.5px] text-muted-foreground">AI 标题候选（点选替换 · 右侧为标题力分）</p>
      <div className="space-y-1">
        {titles.map(title => {
          const strength = scoreTitleStrength(title)
          const active = title === current
          const tone =
            strength.score >= 70
              ? 'text-emerald-600'
              : strength.score >= 50
                ? 'text-amber-600'
                : 'text-muted-foreground'
          return (
            <div key={title} className="flex items-center gap-2">
              <button
                type="button"
                className={`min-w-0 flex-1 truncate text-left ${
                  active ? 'font-medium text-primary' : 'hover:text-primary'
                }`}
                onClick={() => onPick(title)}
                title={title}
              >
                {title}
              </button>
              <span className={`w-7 flex-shrink-0 text-right tabular-nums ${tone}`} title={`标题力 ${strength.score}`}>
                {strength.score}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
