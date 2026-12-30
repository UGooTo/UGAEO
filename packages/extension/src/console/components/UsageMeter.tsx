import { useEffect, useState } from 'react'
import { Coins, Loader2, RefreshCw } from 'lucide-react'
import { summarizeUsage, type UsageRecord, type UsageSummary } from '@ugaeo/core'
import { listUsage } from '../../lib/usage/ledger'
import { fetchOfficialUsage, type OfficialUsageResult } from '../../lib/usage/official'

interface Props {
  /** 传入则只显示该项目累计消耗；不传显示本月汇总 */
  projectId?: string
  /** 设置页展示官方用量接口（失败自动显示本机统计） */
  showOfficial?: boolean
}

function formatNumber(value: number): string {
  return value.toLocaleString('zh-CN')
}

/**
 * 算力账本展示（M6）
 *
 * tokens 必显；金额一律标「估算」并注明以官方账单为准。
 */
export function UsageMeter({ projectId, showOfficial }: Props) {
  const [records, setRecords] = useState<UsageRecord[]>([])
  const [summary, setSummary] = useState<UsageSummary | null>(null)
  const [official, setOfficial] = useState<OfficialUsageResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const load = async (forceOfficial = false) => {
    const all = await listUsage()
    setRecords(projectId ? all.filter(r => r.projectId === projectId) : all)
    if (!projectId) setSummary(summarizeUsage(all))
    if (showOfficial) {
      const result = await fetchOfficialUsage({ force: forceOfficial }).catch(error => ({
        ok: false,
        error: (error as Error).message,
      }))
      setOfficial(result)
    }
    setLoading(false)
  }

  useEffect(() => {
    load().catch(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, showOfficial])

  if (loading) {
    return (
      <p className="py-3 text-center text-[11px] text-muted-foreground">
        <Loader2 className="mx-auto h-3.5 w-3.5 animate-spin" />
      </p>
    )
  }

  if (projectId) {
    const tokens = records.reduce((sum, r) => sum + (r.totalTokens || 0), 0)
    const cost = records.reduce((sum, r) => sum + (r.cost || 0), 0)
    const images = records.reduce((sum, r) => sum + (r.imageCount || 0), 0)
    return (
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        本项目累计：{formatNumber(tokens)} tokens · {records.length} 次调用
        {images ? ` · ${images} 张图` : ''} · 估算 ¥{cost.toFixed(3)}
        <span className="ml-1 text-[10px]">（以官方账单为准）</span>
      </p>
    )
  }

  const month = summary
  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-medium">
          <Coins className="h-4 w-4" /> 本月算力
        </h3>
        <button
          className="uga-btn-ghost px-2 py-1 text-[11px]"
          disabled={refreshing}
          onClick={() => {
            setRefreshing(true)
            void load(true).finally(() => setRefreshing(false))
          }}
        >
          {refreshing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
          刷新
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg border bg-muted/20 p-2.5">
          <p className="text-[10.5px] text-muted-foreground">Tokens</p>
          <p className="mt-0.5 text-lg font-semibold tabular-nums">{formatNumber(month?.monthTokens || 0)}</p>
        </div>
        <div className="rounded-lg border bg-muted/20 p-2.5">
          <p className="text-[10.5px] text-muted-foreground">估算费用（元）</p>
          <p className="mt-0.5 text-lg font-semibold tabular-nums">¥{(month?.monthCost || 0).toFixed(2)}</p>
        </div>
        <div className="rounded-lg border bg-muted/20 p-2.5">
          <p className="text-[10.5px] text-muted-foreground">调用次数</p>
          <p className="mt-0.5 text-lg font-semibold tabular-nums">{month?.monthCalls || 0}</p>
        </div>
      </div>
      <p className="text-[10.5px] leading-relaxed text-muted-foreground">
        金额按内置价格表估算，<span className="font-medium">以官方账单为准</span>。
        {month?.unknownPriceCalls ? `有 ${month.unknownPriceCalls} 次调用的模型不在价格表内，只统计 tokens 不计金额。` : ''}
      </p>

      {showOfficial && (
        <div className="rounded-lg border p-2.5 text-[11px]">
          <p className="mb-1 font-medium">官方用量接口</p>
          {official?.ok && official.data ? (
            <div className="space-y-0.5 text-muted-foreground">
              {official.data.quota && (
                <p>
                  额度：已用 {formatNumber(official.data.quota.used)} {official.data.quota.unit === 'cny' ? '元' : 'tokens'}
                  {typeof official.data.quota.remaining === 'number' ? ` · 剩余 ${formatNumber(official.data.quota.remaining)}` : ''}
                </p>
              )}
              {official.data.month && (
                <p>
                  本月：已用 {formatNumber(official.data.month.used)}
                  {typeof official.data.month.limit === 'number' ? ` / 上限 ${formatNumber(official.data.month.limit)}` : ''}
                </p>
              )}
              {!official.data.quota && !official.data.month && <p>已连接官方用量接口，但未返回汇总数据。</p>}
            </div>
          ) : (
            <p className="text-muted-foreground">
              {official?.error || '官方用量接口暂不可用'}，当前显示<span className="font-medium">本机统计</span>（本机浏览器内所有 AI 调用汇总）。
            </p>
          )}
        </div>
      )}

      {month && month.byTask.length > 0 && (
        <div>
          <p className="mb-1 text-[11px] font-medium">按任务类型 Top 5</p>
          <div className="space-y-1">
            {month.byTask.map(row => (
              <div key={row.taskType} className="flex items-center gap-2 text-[11px]">
                <span className="w-24 flex-shrink-0 truncate text-muted-foreground">{row.taskType}</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${Math.min(100, month.monthTokens ? (row.tokens / month.monthTokens) * 100 : 0)}%` }}
                  />
                </div>
                <span className="w-20 text-right tabular-nums">{formatNumber(row.tokens)}</span>
                <span className="w-16 text-right tabular-nums text-muted-foreground">¥{row.cost.toFixed(3)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {month && month.recent.length > 0 && (
        <div>
          <p className="mb-1 text-[11px] font-medium">最近 20 条</p>
          <div className="max-h-56 space-y-1 overflow-y-auto text-[10.5px]">
            {month.recent.map(record => (
              <div key={record.id} className="flex items-center gap-2 border-b py-1 last:border-0">
                <span className="w-28 flex-shrink-0 text-muted-foreground">
                  {new Date(record.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </span>
                <span className="w-24 flex-shrink-0 truncate">{record.taskType}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{record.model}</span>
                <span className="flex-shrink-0 tabular-nums">
                  {record.imageCount ? `${record.imageCount} 张` : formatNumber(record.totalTokens)}
                </span>
                <span className="w-14 flex-shrink-0 text-right tabular-nums text-muted-foreground">
                  {record.cost !== undefined ? `¥${record.cost.toFixed(3)}` : '—'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {records.length === 0 && !month?.recent.length && (
        <p className="text-[11px] text-muted-foreground">本月还没有 AI 调用记录。生成一篇文章后这里会出现 tokens 与估算费用。</p>
      )}
    </div>
  )
}
