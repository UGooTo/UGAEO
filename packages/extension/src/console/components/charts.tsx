import { useId } from 'react'

/**
 * 轻量图表
 *
 * 没引 recharts：控制台只要三种图形（趋势、横向条形、漏斗），
 * 自己画 SVG 反而更可控 —— 能直接用主题变量，也不给扩展包加 100KB。
 * 统一约定：颜色走 currentColor / CSS 变量，深色主题自动跟随。
 */

const PRIMARY = 'hsl(var(--primary))'

export interface TrendPointLike {
  date: string
  views: number
  interactions: number
  inquiries: number
}

/** 增长曲线：面积 + 折线 + 稀疏刻度 */
export function TrendChart({
  points,
  height = 168,
  metric = 'views',
  label = '阅读',
}: {
  points: TrendPointLike[]
  height?: number
  metric?: 'views' | 'interactions' | 'inquiries'
  label?: string
}) {
  const gid = useId().replace(/:/g, '')
  const W = 640
  const H = height
  const padX = 8
  const padTop = 14
  const padBottom = 26

  const values = points.map(p => p[metric])
  const max = Math.max(1, ...values)
  const stepX = points.length > 1 ? (W - padX * 2) / (points.length - 1) : 0
  const y = (v: number) => padTop + (1 - v / max) * (H - padTop - padBottom)

  const line = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${(padX + i * stepX).toFixed(1)},${y(p[metric]).toFixed(1)}`)
    .join(' ')
  const area = points.length
    ? `${line} L${(padX + (points.length - 1) * stepX).toFixed(1)},${H - padBottom} L${padX},${H - padBottom} Z`
    : ''

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${label}趋势`}>
        <defs>
          <linearGradient id={`g${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={PRIMARY} stopOpacity="0.22" />
            <stop offset="100%" stopColor={PRIMARY} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75].map(r => (
          <line
            key={r}
            x1={padX}
            x2={W - padX}
            y1={padTop + r * (H - padTop - padBottom)}
            y2={padTop + r * (H - padTop - padBottom)}
            stroke="hsl(var(--border))"
            strokeDasharray="3 5"
            vectorEffect="non-scaling-stroke"
          />
        ))}

        {area && <path d={area} fill={`url(#g${gid})`} />}
        {line && (
          <path
            d={line}
            fill="none"
            stroke={PRIMARY}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}

        {points.map((p, i) => {
          const isLast = i === points.length - 1
          return (
            <g key={p.date}>
              {(isLast || i % 3 === 0) && (
                <circle
                  cx={padX + i * stepX}
                  cy={y(p[metric])}
                  r={isLast ? 3.5 : 2}
                  fill={isLast ? PRIMARY : 'hsl(var(--background))'}
                  stroke={PRIMARY}
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {(isLast || i % 3 === 0) && (
                <text
                  x={padX + i * stepX}
                  y={H - 8}
                  textAnchor={i === 0 ? 'start' : isLast ? 'end' : 'middle'}
                  className="fill-muted-foreground"
                  style={{ fontSize: 9 }}
                >
                  {p.date.slice(5)}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** 横向条形：用于「各平台阅读」这类排名 */
export function BarList({
  rows,
  valueLabel = '',
  emptyText = '暂无数据',
}: {
  rows: Array<{ label: string; value: number; hint?: string }>
  valueLabel?: string
  emptyText?: string
}) {
  const max = Math.max(1, ...rows.map(r => r.value))
  if (!rows.length) {
    return <p className="py-6 text-center text-xs text-muted-foreground">{emptyText}</p>
  }
  return (
    <ul className="space-y-2.5">
      {rows.map(row => (
        <li key={row.label} className="group">
          <div className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="truncate font-medium">{row.label}</span>
            <span className="flex-shrink-0 tabular-nums text-muted-foreground">
              {row.value.toLocaleString()}
              {valueLabel}
              {row.hint && <span className="ml-1.5 text-[10px] opacity-70">{row.hint}</span>}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-600 transition-[width] duration-500"
              style={{ width: `${Math.max(2, (row.value / max) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

/** 漏斗：按最大值归一化，数字单独成列，绝不溢出容器 */
export function FunnelBars({
  steps,
}: {
  steps: Array<{ label: string; value: number }>
}) {
  const max = Math.max(1, ...steps.map(s => s.value))
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
        <span className="w-10 flex-shrink-0" />
        <span className="flex-1" />
        <span className="w-14 flex-shrink-0 text-right">数量</span>
        <span className="w-11 flex-shrink-0 text-right">转化</span>
      </div>
      {steps.map((step, i) => {
        const width = step.value > 0 ? Math.max(2, (step.value / max) * 100) : 0
        const prev = i === 0 ? step.value : steps[i - 1].value
        const conv = i === 0 ? null : prev > 0 ? (step.value / prev) * 100 : 0
        return (
          <div key={step.label} className="flex items-center gap-3">
            <span className="w-10 flex-shrink-0 text-right text-[11px] text-muted-foreground">
              {step.label}
            </span>
            <div className="h-6 flex-1 overflow-hidden rounded-md bg-muted/60">
              <div
                className="h-full rounded-md bg-gradient-to-r from-emerald-500 to-emerald-400 transition-[width] duration-500"
                style={{ width: `${width}%` }}
              />
            </div>
            <span className="w-14 flex-shrink-0 text-right text-[11px] tabular-nums">
              {step.value.toLocaleString()}
            </span>
            <span className="w-11 flex-shrink-0 text-right text-[10px] tabular-nums text-muted-foreground">
              {conv === null ? '—' : `${conv.toFixed(conv >= 10 ? 0 : 1)}%`}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** 表格行内的小趋势线 */
export function Sparkline({ values, width = 72, height = 20 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return <span className="text-[10px] text-muted-foreground">—</span>
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const span = Math.max(1, max - min)
  const d = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (width - 2) + 1
      const y = height - 2 - ((v - min) / span) * (height - 4)
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg width={width} height={height} aria-hidden className="text-primary">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
    </svg>
  )
}
