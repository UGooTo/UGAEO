import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Activity, BookOpen, Lightbulb, Loader2, RefreshCw, TrendingUp, Users } from 'lucide-react'
import {
  POTENTIAL_LEVEL_LABEL,
  buildCalibrationSamples,
  buildGrowthReport,
  buildKnowledgeRoi,
  evaluateCalibration,
  formatCompact,
  type ContentProject,
  type Lead,
  type MetricSnapshotRecord,
  type PublishJob,
  type Review,
  type ReviewAction,
} from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { getProject, listProjects, nextVersion, saveProject } from '../../lib/content/project-service'
import { listSnapshots, saveSnapshot } from '../../lib/db/metrics'
import { listLeads } from '../../lib/db/leads'
import { listJobs } from '../../lib/db/jobs'
import { listReviews, saveReview } from '../../lib/db/reviews'
import { formatRelative } from '../lib/format'
import { TrendChart } from '../components/charts'
import { LeadInbox } from '../components/LeadInbox'
import { ReviewCard } from '../components/ReviewCard'
import { usePersistentState } from '../lib/drafts'

type Tab = 'overview' | 'leads' | 'review' | 'knowledge'

const TABS: Array<{ id: Tab; label: string; icon: typeof TrendingUp }> = [
  { id: 'overview', label: '总览', icon: TrendingUp },
  { id: 'leads', label: '线索', icon: Users },
  { id: 'review', label: '复盘', icon: Lightbulb },
  { id: 'knowledge', label: '资料回报', icon: BookOpen },
]

const SOURCE_LABEL: Record<string, string> = { api: '自动', page: '页面', manual: '手填' }
const METRIC_FIELDS = ['views', 'likes', 'comments', 'collects', 'shares'] as const
const METRIC_LABEL: Record<(typeof METRIC_FIELDS)[number], string> = {
  views: '阅读',
  likes: '点赞',
  comments: '评论',
  collects: '收藏',
  shares: '转发',
}

interface GrowthData {
  projects: ContentProject[]
  snapshots: MetricSnapshotRecord[]
  leads: Lead[]
  jobs: PublishJob[]
  reviews: Review[]
}

export function GrowthPage() {
  const navigate = useNavigate()
  const { platforms, setNotice } = useConsoleStore()
  const [tab, setTab] = usePersistentState<Tab>('growth:tab', 'overview', { label: '增长 · 当前标签' })
  const [data, setData] = useState<GrowthData>({ projects: [], snapshots: [], leads: [], jobs: [], reviews: [] })
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)
  const [trendMetric, setTrendMetric] = usePersistentState<'views' | 'interactions' | 'inquiries'>(
    'growth:trendMetric',
    'views',
    { label: '增长 · 趋势指标' }
  )
  const [backfillDraft, setBackfillDraft] = usePersistentState<{
    projectId: string | null
    platform: string
    values: Record<string, string>
  }>('growth:backfill', { projectId: null, platform: '', values: {} }, { label: '增长 · 效果回填草稿' })
  const backfillProjectId = backfillDraft.projectId
  const backfillPlatform = backfillDraft.platform
  const backfillValues = backfillDraft.values
  const setBackfillProjectId = (value: string | null) => setBackfillDraft(prev => ({ ...prev, projectId: value }))
  const setBackfillPlatform = (value: string) => setBackfillDraft(prev => ({ ...prev, platform: value }))
  const setBackfillValues = (
    updater: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)
  ) =>
    setBackfillDraft(prev => ({
      ...prev,
      values: typeof updater === 'function' ? updater(prev.values) : updater,
    }))

  const load = useCallback(async () => {
    const [projects, snapshots, leads, jobs, reviews] = await Promise.all([
      listProjects(),
      listSnapshots(),
      listLeads(),
      listJobs(),
      listReviews(),
    ])
    setData({ projects, snapshots, leads, jobs, reviews })
    setLoading(false)
  }, [])

  useEffect(() => {
    load().catch(() => setLoading(false))
  }, [load])

  const report = useMemo(
    () =>
      buildGrowthReport({
        projects: data.projects,
        snapshots: data.snapshots,
        leads: data.leads,
        jobs: data.jobs,
        usage: [],
      }),
    [data]
  )
  const roi = useMemo(() => buildKnowledgeRoi(data.projects, data.leads), [data.projects, data.leads])
  // v5.2：潜力自检校准（样本 ≥ 10 才展示分组对比；相关性 < 0.2 提示分数仅供参考）
  const calibration = useMemo(
    () => evaluateCalibration(buildCalibrationSamples(data.projects, data.snapshots, data.leads)),
    [data]
  )

  const platformName = (id?: string) => (id ? platforms.find(p => p.id === id)?.name || id : '')
  const trendPoints = useMemo(
    () =>
      report.trend.map(point => ({
        date: point.date,
        views: point.views,
        interactions: point.interactions,
        inquiries: point.leads,
      })),
    [report.trend]
  )

  const refreshMetrics = async () => {
    setRefreshing(true)
    try {
      const response = await chrome.runtime.sendMessage({ type: 'METRICS_SYNC_V2', payload: { force: true } })
      if (!response?.ok) throw new Error(response?.error || '刷新失败')
      const result = response.data as {
        updated: number
        skipped: number
        failed?: unknown[]
        probes?: { updated?: number }
      }
      setNotice({
        kind: result.updated || result.probes?.updated ? 'ok' : 'info',
        text: `指标已刷新：自动更新 ${result.updated} 个${
          result.probes ? `，页面读取 ${result.probes.updated ?? 0} 个` : ''
        }${result.failed?.length ? `，${result.failed.length} 个失败` : ''}；其余平台请手填`,
      })
      await load()
    } catch (error) {
      setNotice({ kind: 'error', text: `刷新失败：${(error as Error).message}` })
    } finally {
      setRefreshing(false)
    }
  }

  const generateReview = async () => {
    setReviewBusy(true)
    try {
      const response = await chrome.runtime.sendMessage({ type: 'REVIEW_GENERATE', payload: { force: false } })
      if (!response?.ok) throw new Error(response?.error || '复盘失败')
      setNotice({
        kind: 'ok',
        text: response.cached ? '数据没有变化，沿用上次复盘（未重复消耗算力）' : '已生成本周复盘',
      })
      await load()
    } catch (error) {
      setNotice({ kind: 'error', text: `复盘失败：${(error as Error).message}` })
    } finally {
      setReviewBusy(false)
    }
  }

  const toggleAction = async (review: Review, actionId: string) => {
    const next: Review = {
      ...review,
      actions: review.actions.map(item => (item.id === actionId ? { ...item, done: true } : item)),
    }
    await saveReview(next)
    await load()
  }

  const runAction = async (review: Review, action: ReviewAction) => {
    if (actionBusy) return
    setActionBusy(true)
    try {
      if (action.type === 'create_next') {
        if (!action.projectId) throw new Error('该动作没有指定内容，请手动在创作页新建')
        const parent = await getProject(action.projectId)
        if (!parent) throw new Error('原内容不存在或已删除')
        const next = await nextVersion(parent)
        await toggleAction(review, action.id)
        setNotice({ kind: 'ok', text: `已基于「${parent.title}」创建第 ${next.version} 版` })
        navigate(`/project/${next.id}`)
        return
      }
      if (action.type === 'adjust_presets' || action.type === 'fix_platform') {
        await toggleAction(review, action.id)
        navigate('/settings')
        return
      }
      if (action.type === 'add_knowledge') {
        await toggleAction(review, action.id)
        navigate('/knowledge')
        return
      }
      if (action.type === 'experiment_title') {
        if (!action.projectId) throw new Error('该动作没有指定内容')
        const project = await getProject(action.projectId)
        if (!project) throw new Error('原内容不存在或已删除')
        const response = await chrome.runtime.sendMessage({
          type: 'AI_TASK',
          payload: { type: 'title', title: project.title, platform: action.platform || 'zhihu' },
        })
        if (!response?.ok) throw new Error(response?.error || 'AI 未返回标题')
        const titles = (Array.isArray(response.data) ? response.data : []).filter(Boolean).slice(0, 2) as string[]
        if (!titles.length) throw new Error('AI 没有给出可用标题')
        await saveProject({ ...project, meta: { ...(project.meta || {}), titleCandidates: titles } })
        await toggleAction(review, action.id)
        setNotice({ kind: 'ok', text: `已为「${project.title}」保存 ${titles.length} 个标题备选` })
        return
      }
      await toggleAction(review, action.id)
    } catch (error) {
      setNotice({ kind: 'error', text: `执行失败：${(error as Error).message}` })
    } finally {
      setActionBusy(false)
    }
  }

  const openBackfill = (projectId: string, platformsOfProject: string[]) => {
    setBackfillProjectId(projectId)
    setBackfillPlatform(platformsOfProject[0] || '')
    setBackfillValues({})
  }

  const submitBackfill = async () => {
    if (!backfillProjectId || !backfillPlatform) {
      setNotice({ kind: 'error', text: '先选择内容与平台' })
      return
    }
    const metrics: Partial<Record<(typeof METRIC_FIELDS)[number], number>> = {}
    for (const field of METRIC_FIELDS) {
      const raw = (backfillValues[field] || '').trim()
      if (!raw) continue
      const num = Number(raw)
      if (Number.isFinite(num) && num >= 0) metrics[field] = Math.round(num)
    }
    if (!Object.keys(metrics).length) {
      setNotice({ kind: 'error', text: '至少填一个数字（如阅读数）' })
      return
    }
    const now = Date.now()
    await saveSnapshot({
      id: `snap-manual-${backfillProjectId}-${backfillPlatform}-${now}`,
      projectId: backfillProjectId,
      platform: backfillPlatform,
      at: now,
      source: 'manual',
      ...metrics,
    })
    setBackfillProjectId(null)
    setBackfillValues({})
    setNotice({ kind: 'ok', text: '已回填数据' })
    await load()
  }

  const latestReview = data.reviews[0] || null
  const isEmpty = data.projects.length === 0 && data.leads.length === 0
  const backfillRow = backfillProjectId ? report.contents.find(row => row.projectId === backfillProjectId) : null

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="uga-eyebrow">增长</p>
          <h1 className="uga-page-title mt-1">效果、线索与复盘</h1>
          <p className="uga-page-desc">以有效询盘与成交为核心：看内容效果、记线索、做复盘、算资料回报。</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="uga-seg">
          {TABS.map(item => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={active ? 'uga-seg-item-active' : 'uga-seg-item'}
              >
                <Icon className="h-3.5 w-3.5" /> {item.label}
              </button>
            )
          })}
        </div>
        <div className="ml-auto flex items-center gap-2 text-[11px] text-muted-foreground">
          <span>
            数据来源：自动 {report.sourceCounts.api} / 页面 {report.sourceCounts.page} / 手填 {report.sourceCounts.manual}
          </span>
          <button className="uga-btn-secondary px-2.5 py-1.5 text-[11px]" onClick={() => void refreshMetrics()} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            刷新数据
          </button>
        </div>
      </div>

      {tab === 'overview' && !loading && (
        <section className="uga-card space-y-1.5 p-4 text-[11px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Activity className="h-3.5 w-3.5 text-primary" /> 潜力自检校准
            </span>
            <span className="tabular-nums">
              样本 n = {calibration.sampleCount} / {calibration.minSample}
            </span>
            {calibration.sufficient && calibration.spearman !== null && (
              <span
                className={`rounded border px-1.5 py-0.5 text-[10.5px] ${
                  calibration.status === 'weak'
                    ? 'border-amber-200 bg-amber-50 text-amber-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                }`}
              >
                等级 vs 阅读 ρ = {calibration.spearman.toFixed(2)}
              </span>
            )}
            {calibration.sufficient &&
              calibration.groups.map(group => (
                <span key={group.level} className="rounded bg-muted/60 px-1.5 py-0.5">
                  {POTENTIAL_LEVEL_LABEL[group.level]} n={group.count} · 均阅读 {formatCompact(group.avgViews)} · 均线索 {group.avgLeads}
                </span>
              ))}
          </div>
          <p className="leading-relaxed">
            {calibration.message}。给文章做「潜力自检」并发布回填后，样本 ≥ {calibration.minSample} 才展示分组对比；样本不足时分数只作内部参考。
          </p>
        </section>
      )}

      {loading ? (
        <p className="py-16 text-center text-xs text-muted-foreground"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></p>
      ) : tab === 'overview' ? (
        <div className="space-y-4">
          {isEmpty ? (
            <section className="uga-empty space-y-2 py-12">
              <p className="text-sm font-medium text-foreground">发布并打开归因短链后，这里会出现线索与数据</p>
              <p>先把内容发布到一个平台，或在「线索」里粘贴第一条咨询。</p>
              <button className="uga-btn-secondary mx-auto px-3 py-1.5" onClick={() => setTab('leads')}>
                粘贴第一条咨询
              </button>
            </section>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: '有效询盘', value: String(report.kpi.qualified), hint: `共 ${report.kpi.leads} 条线索` },
                  { label: '成交 / 金额', value: `${report.kpi.won}`, hint: `金额 ¥${formatCompact(report.kpi.revenue)}` },
                  {
                    label: '每条有效询盘算力成本',
                    value: report.kpi.costPerQualifiedLead === null ? '—' : `¥${report.kpi.costPerQualifiedLead.toFixed(2)}`,
                    hint: report.kpi.costPerQualifiedLead === null ? '暂未记录算力消耗' : `合计 ¥${report.kpi.costCny.toFixed(2)}`,
                  },
                  { label: '已分发内容', value: String(report.kpi.distributed), hint: `内容共 ${report.kpi.contents} 篇` },
                ].map(card => (
                  <div key={card.label} className="uga-card uga-card-hover p-4">
                    <p className="uga-kpi-label">{card.label}</p>
                    <p className="uga-kpi-value mt-1.5">{card.value}</p>
                    <p className="mt-1 text-[10.5px] text-muted-foreground">{card.hint}</p>
                  </div>
                ))}
              </div>

              <section className="uga-card p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="uga-section-title">近 14 天趋势</h2>
                  <div className="flex gap-1 text-[11px]">
                    {([
                      ['views', '阅读'],
                      ['interactions', '互动'],
                      ['inquiries', '线索'],
                    ] as const).map(([metric, label]) => (
                      <button
                        key={metric}
                        className={`rounded px-2 py-0.5 ${trendMetric === metric ? 'bg-primary/10 text-primary' : 'text-muted-foreground'}`}
                        onClick={() => setTrendMetric(metric)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <TrendChart points={trendPoints} metric={trendMetric} label={trendMetric === 'inquiries' ? '线索' : trendMetric === 'views' ? '阅读' : '互动'} />
              </section>

              <section className="uga-card overflow-hidden">
                <div className="flex items-center justify-between border-b px-4 py-3">
                  <h2 className="uga-section-title">内容效果（按有效询盘 / 成交排序）</h2>
                  <span className="text-[11px] text-muted-foreground">阅读合计 {formatCompact(report.kpi.views)}</span>
                </div>
                {report.contents.length === 0 ? (
                  <p className="p-6 text-center text-xs text-muted-foreground">还没有内容。「创作」里生成第一篇后回来查看。</p>
                ) : (
                  <table className="uga-table">
                    <thead>
                      <tr>
                        <th className="px-4 py-2 text-left font-medium">标题</th>
                        <th className="px-2 py-2 text-right font-medium">平台</th>
                        <th className="px-2 py-2 text-right font-medium">阅读</th>
                        <th className="px-2 py-2 text-right font-medium">互动</th>
                        <th className="px-2 py-2 text-right font-medium">线索</th>
                        <th className="px-2 py-2 text-right font-medium">有效</th>
                        <th className="px-2 py-2 text-right font-medium">成本</th>
                        <th className="px-2 py-2 text-left font-medium">来源</th>
                        <th className="px-2 py-2 text-right font-medium">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.contents.map(row => (
                        <tr key={row.projectId}>
                          <td className="max-w-[260px] px-4 py-2">
                            <button className="block w-full truncate text-left font-medium hover:text-primary" onClick={() => navigate(`/project/${row.projectId}`)} title={row.title}>
                              {row.title}
                            </button>
                            <span className="text-[10px] text-muted-foreground">
                              {row.type === 'imagetext' ? '图文' : '长文'} · {formatRelative(row.updatedAt)}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">{row.platforms.length}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{formatCompact(row.views)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{formatCompact(row.interactions)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{row.leads}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{row.qualified}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{row.costCny ? `¥${row.costCny.toFixed(2)}` : '—'}</td>
                          <td className="px-2 py-2 text-[10px] text-muted-foreground">
                            {row.sources.length ? row.sources.map(source => SOURCE_LABEL[source] || source).join('/') : '待手填'}
                          </td>
                          <td className="px-2 py-2 text-right">
                            <button className="text-primary hover:underline" onClick={() => openBackfill(row.projectId, row.platforms)}>
                              回填
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              {backfillRow && (
                <section className="uga-card space-y-2 p-4 text-[11px]">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-medium">回填数据：{backfillRow.title}</h3>
                    <button className="ml-auto text-muted-foreground hover:text-foreground" onClick={() => setBackfillProjectId(null)}>
                      取消
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select className="uga-input h-8 w-28 text-[11px]" value={backfillPlatform} onChange={e => setBackfillPlatform(e.target.value)}>
                      <option value="">选择平台</option>
                      {backfillRow.platforms.map(pid => (
                        <option key={pid} value={pid}>{platformName(pid)}</option>
                      ))}
                    </select>
                    {METRIC_FIELDS.map(field => (
                      <input
                        key={field}
                        className="uga-input h-8 w-16 text-[11px]"
                        placeholder={METRIC_LABEL[field]}
                        inputMode="numeric"
                        value={backfillValues[field] || ''}
                        onChange={e => setBackfillValues(prev => ({ ...prev, [field]: e.target.value }))}
                      />
                    ))}
                    <button className="uga-btn-secondary h-8 px-2.5 text-[11px]" onClick={() => void submitBackfill()}>
                      保存回填
                    </button>
                  </div>
                  <p className="text-[10.5px] text-muted-foreground">手填数据会标注「手填」来源，不覆盖自动采集的数值。</p>
                </section>
              )}
            </>
          )}
        </div>
      ) : tab === 'leads' ? (
        <LeadInbox onChanged={() => void load()} />
      ) : tab === 'review' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              复盘基于本周数据生成：结论 + 发现 + 可直接执行的动作（出一版 / 调平台 / 补资料）。数据没变时不会重复调用 AI。
            </p>
            <button className="uga-btn-primary flex-shrink-0 px-3 py-1.5 text-xs" disabled={reviewBusy} onClick={() => void generateReview()}>
              {reviewBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lightbulb className="h-3.5 w-3.5" />}
              生成复盘
            </button>
          </div>
          {latestReview ? (
            <>
              <ReviewCard review={latestReview} busy={actionBusy} onAction={action => void runAction(latestReview, action)} />
              {data.reviews.length > 1 && (
                <section className="space-y-2">
                  <h2 className="text-xs font-medium text-muted-foreground">历史复盘（{data.reviews.length - 1}）</h2>
                  {data.reviews.slice(1).map(review => (
                    <ReviewCard key={review.id} review={review} busy={actionBusy} onAction={action => void runAction(review, action)} />
                  ))}
                </section>
              )}
            </>
          ) : (
            <div className="uga-card p-8 text-center text-xs text-muted-foreground">
              还没有复盘。点「生成复盘」，AI 会根据当前数据给出结论与下一步动作。
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <section className="uga-card overflow-hidden">
            <div className="border-b px-4 py-3">
              <h2 className="text-sm font-medium">资料回报</h2>
              <p className="mt-0.5 text-[11px] text-muted-foreground">哪份品牌资料被引用最多、带来了多少有效询盘与成交。</p>
            </div>
            {roi.rows.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted-foreground">
                还没有内容引用知识库资料。到「知识库」导入品牌档案与产品资料后，重新生成的内容会自动引用。
              </p>
            ) : (
              <table className="w-full text-[11px]">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">资料</th>
                    <th className="px-2 py-2 text-right font-medium">被引用内容</th>
                    <th className="px-2 py-2 text-right font-medium">有效询盘</th>
                    <th className="px-2 py-2 text-right font-medium">成交</th>
                    <th className="px-2 py-2 text-right font-medium">金额</th>
                  </tr>
                </thead>
                <tbody>
                  {roi.rows.map(row => (
                    <tr key={row.docId} className="border-t">
                      <td className="max-w-[320px] truncate px-4 py-2 font-medium">{row.title}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{row.citedBy}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{row.qualifiedLeads}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{row.won}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{row.revenue ? `¥${formatCompact(row.revenue)}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="uga-card space-y-2 p-4 text-xs">
            <h2 className="text-sm font-medium">资料缺口（{roi.gaps.length}）</h2>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              还没有归属到任何内容的咨询问题：说明这些问题是现有资料没接住的，补进知识库后再生成内容更容易被引用与成交。
            </p>
            {roi.gaps.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">暂无缺口线索。</p>
            ) : (
              <ul className="space-y-1.5 text-[11px]">
                {roi.gaps.map((gap, index) => (
                  <li key={index} className="flex items-start gap-2 rounded-lg border p-2">
                    <span className="flex-1 leading-relaxed">{gap.text}</span>
                    {gap.count > 1 && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">×{gap.count}</span>}
                    {gap.platform && <span className="text-[10px] text-muted-foreground">{platformName(gap.platform)}</span>}
                  </li>
                ))}
              </ul>
            )}
            <button className="uga-btn-secondary px-3 py-1.5 text-[11px]" onClick={() => navigate('/knowledge')}>
              <BookOpen className="h-3.5 w-3.5" /> 去知识库补充资料
            </button>
          </section>
        </div>
      )}
    </div>
  )
}
