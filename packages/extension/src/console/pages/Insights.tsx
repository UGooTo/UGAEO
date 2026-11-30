import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  BarChart3,
  Crosshair,
  Download,
  Gauge,
  KeyRound,
  Link2,
  MessageSquare,
  Plus,
  RefreshCw,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react'
import {
  buildAttributionLink,
  buildReviewPrompt,
  buildTrackingCode,
  byPlatform,
  channelBreakdown,
  contentStats,
  formatCompact,
  funnel,
  parseNextActions,
  rate,
  summarize,
  trendSeries,
  type ContentRecord,
  type Inquiry,
} from '@ugaeo/core'
import { BarList, FunnelBars, Sparkline, TrendChart } from '../components/charts'
import { useConsoleStore } from '../lib/store'
import { useInsightsStore } from '../lib/insights-store'
import { renderMarkdownLite } from '../lib/markdown-lite'
import {
  DEFAULT_ATTRIBUTION_SETTINGS,
  getAttributionSettings,
  isAttributionReady,
  saveAttributionSettings,
  type AttributionSettings,
} from '../../lib/attribution-settings'
import { pingAttribution } from '../../lib/insights/register'

type Tab = 'content' | 'inquiry' | 'review'

const CHANNEL_LABEL: Record<Inquiry['channel'], string> = {
  comment: '评论',
  dm: '私信',
  form: '表单',
  phone: '电话',
  wechat: '微信',
  other: '其他',
}

const STAGE_LABEL: Record<Inquiry['stage'], string> = {
  new: '待跟进',
  contacted: '已联系',
  won: '已成交',
  lost: '无下文',
}

export function InsightsPage() {
  const { perf, inquiries, ready, syncing, refresh, syncMetrics, seedDemo, clearDemoData, exportJson } =
    useInsightsStore()
  const platforms = useConsoleStore(state => state.platforms)
  const [tab, setTab] = useState<Tab>('content')
  const [metric, setMetric] = useState<'views' | 'interactions' | 'inquiries'>('views')
  const [note, setNote] = useState<{ type: 'ok' | 'error'; text: string } | null>(null)
  const [manual, setManual] = useState<{ contentId: string; platform: string } | null>(null)
  const [inquiryOpen, setInquiryOpen] = useState(false)
  const [attrOpen, setAttrOpen] = useState(false)
  const [attr, setAttr] = useState<AttributionSettings>(DEFAULT_ATTRIBUTION_SETTINGS)

  useEffect(() => {
    refresh().catch(() => {})
    getAttributionSettings()
      .then(setAttr)
      .catch(() => {})
  }, [refresh])

  const nameOf = useMemo(() => {
    const map = new Map(platforms.map(p => [p.id, p.name]))
    return (id: string) => map.get(id) || id
  }, [platforms])

  const kpi = useMemo(() => summarize(perf, inquiries), [perf, inquiries])
  const platformRows = useMemo(() => byPlatform(perf, inquiries), [perf, inquiries])
  const trend = useMemo(() => trendSeries(perf, inquiries, 14), [perf, inquiries])
  const contents = useMemo(() => contentStats(perf, inquiries), [perf, inquiries])
  const channels = useMemo(() => channelBreakdown(inquiries), [inquiries])
  const funnelSteps = useMemo(() => funnel(kpi), [kpi])

  const hasDemo = perf.some(r => r.demo)
  const conversion = rate(kpi.inquiries, kpi.views)
  const interactionRate = rate(kpi.interactions, kpi.views)

  const handleSync = async () => {
    setNote(null)
    try {
      const r = await syncMetrics()
      setNote({
        type: 'ok',
        text: `已更新 ${r.updated} 个平台${r.failed ? `，${r.failed} 个失败（可在表格里手填）` : ''}`,
      })
    } catch (error) {
      setNote({ type: 'error', text: (error as Error).message })
    }
  }

  const handleExport = async () => {
    const json = await exportJson()
    await navigator.clipboard.writeText(json).catch(() => {})
    setNote({ type: 'ok', text: '已复制 JSON 到剪贴板' })
  }

  const attrReady = isAttributionReady(attr)

  /** 点「归因设置」：先重读一次最新配置再开窗，避免用到首屏默认值把已存令牌覆盖掉 */
  const openAttribution = async () => {
    try {
      // 读取正常是毫秒级；万一 storage 卡住，600ms 后也要开窗，绝不能让按钮看起来没反应
      const next = await Promise.race([
        getAttributionSettings(),
        new Promise<AttributionSettings>(resolve => setTimeout(() => resolve(attr), 600)),
      ])
      setAttr(next)
    } catch {
      /* 读不到就用当前值，弹窗仍然要能打开 */
    }
    setAttrOpen(true)
  }

  /** 点平台标签复制该「内容 × 平台」的归因链接 */
  const handleCopyLink = async (contentId: string, platform: string) => {
    const code = buildTrackingCode(contentId, platform)
    const landing = attr?.landingUrl || 'https://www.ugooto.cn/'
    const link =
      attrReady && attr
        ? `${attr.origin.replace(/\/+$/, '')}/l/${code}`
        : buildAttributionLink({ targetUrl: landing, code, platform, contentId }).url
    await navigator.clipboard.writeText(link).catch(() => {})
    setNote({
      type: 'ok',
      text: attrReady ? `已复制短链 · ${link}` : '短链服务未配置，已复制带 UTM 的普通链接',
    })
  }

  /**
   * 三个弹窗必须挂在两个分支的公共位置。
   * 早期这里是「空数据」分支提前 return，只渲染了 Header，
   * 导致还没有效果数据时点「归因设置」毫无反应（状态变了但没有弹窗组件）。
   */
  const dialogs = (
    <>
      {manual && (
        <ManualMetricsDialog
          target={manual}
          name={nameOf(manual.platform)}
          onClose={() => setManual(null)}
        />
      )}
      {inquiryOpen && <InquiryDialog records={perf} nameOf={nameOf} onClose={() => setInquiryOpen(false)} />}
      {attrOpen && (
        <AttributionDialog initial={attr} onClose={() => setAttrOpen(false)} onSaved={next => setAttr(next)} />
      )}
    </>
  )

  if (ready && !perf.length) {
    return (
      <div className="space-y-5">
        <Header
          onSync={handleSync}
          onExport={handleExport}
          syncing={syncing}
          attrReady={attrReady}
          onAttribution={openAttribution}
        />
        <div className="rounded-xl border bg-card p-10 text-center">
          <BarChart3 className="mx-auto h-8 w-8 text-muted-foreground/60" />
          <p className="mt-3 text-sm font-medium">还没有效果数据</p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
            发布一次文章后，各平台的链接会自动入账；阅读数可以自动取（CSDN / 掘金 / 知乎）或手填。
          </p>
          <p className="mx-auto mt-1 max-w-md text-[11px] leading-relaxed text-muted-foreground">
            短链服务可以先配好：右上角「归因设置」填令牌，之后发布的每篇文章都会自动登记。
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button className="uga-btn-secondary px-3 py-1.5 text-xs" onClick={openAttribution}>
              配置归因短链
            </button>
            <button className="uga-btn-secondary px-3 py-1.5 text-xs" onClick={() => seedDemo()}>
              载入示例数据看看
            </button>
            <a className="uga-btn-primary px-3 py-1.5 text-xs" href="#/sync">
              去发布文章
            </a>
          </div>
        </div>
        {dialogs}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <Header
        onSync={handleSync}
        onExport={handleExport}
        syncing={syncing}
        attrReady={attrReady}
        onAttribution={openAttribution}
      />

      {note && (
        <div
          className={`rounded-lg px-3 py-2 text-[11px] ${
            note.type === 'ok' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'
          }`}
        >
          {note.text}
        </div>
      )}

      {hasDemo && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-[11px] text-muted-foreground">
          <span>当前包含示例数据，仅用于预览图表。</span>
          <button className="text-primary hover:underline" onClick={() => clearDemoData()}>
            清空示例
          </button>
        </div>
      )}

      {/* KPI */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          icon={Gauge}
          label="分发内容"
          value={String(kpi.contents)}
          hint={`成功 ${kpi.published} 次 · 草稿 ${kpi.draft} 次`}
        />
        <KpiCard
          icon={TrendingUp}
          label="总阅读"
          value={formatCompact(kpi.views)}
          hint={`互动率 ${interactionRate.toFixed(1)}%`}
        />
        <KpiCard
          icon={MessageSquare}
          label="询盘"
          value={String(kpi.inquiries)}
          hint={`阅读转化 ${conversion.toFixed(2)}%`}
        />
        <KpiCard
          icon={Target}
          label="成交"
          value={String(kpi.won)}
          hint={kpi.revenue ? `金额 ${formatCompact(kpi.revenue)}` : '尚未标记成交'}
        />
      </div>

      {/* 趋势 */}
      <section className="rounded-xl border bg-card p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium">近 14 天增长</h2>
            <p className="text-[11px] text-muted-foreground">
              按每日累计快照汇总，不重复累加
              {kpi.bestPlatform ? ` · 阅读最高：${nameOf(kpi.bestPlatform)}` : ''}
            </p>
          </div>
          <div className="flex rounded-lg border p-0.5">
            {(
              [
                ['views', '阅读'],
                ['interactions', '互动'],
                ['inquiries', '询盘'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setMetric(key)}
                className={`rounded-md px-2.5 py-1 text-[11px] transition-colors ${
                  metric === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <TrendChart
          points={trend}
          metric={metric}
          label={metric === 'views' ? '阅读' : metric === 'interactions' ? '互动' : '询盘'}
        />
      </section>

      {/* 平台 + 漏斗 */}
      <div className="grid gap-4 xl:grid-cols-2">
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-medium">
            <BarChart3 className="h-3.5 w-3.5 text-muted-foreground" />
            平台表现
          </h2>
          <BarList
            rows={platformRows.slice(0, 8).map(r => ({
              label: nameOf(r.platform),
              value: r.views,
              hint: r.inquiries ? `询盘 ${r.inquiries}` : undefined,
            }))}
          />
        </section>

        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-medium">
            <Crosshair className="h-3.5 w-3.5 text-muted-foreground" />
            转化漏斗
          </h2>
          <FunnelBars steps={funnelSteps} />
          <p className="mt-3 text-[10.5px] leading-relaxed text-muted-foreground">
            右侧百分比为相对上一层的转化率；询盘靠归因码或手填来源挂到内容上。
          </p>
        </section>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 rounded-lg border bg-muted/40 p-1">
        {(
          [
            ['content', `内容 (${contents.length})`],
            ['inquiry', `询盘 (${inquiries.length})`],
            ['review', '复盘建议'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === key ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'content' && (
        <ContentTable
          records={perf}
          stats={contents}
          nameOf={nameOf}
          onManual={(contentId, platform) => setManual({ contentId, platform })}
          onCopyLink={handleCopyLink}
        />
      )}
      {tab === 'inquiry' && (
        <InquiryList
          inquiries={inquiries}
          records={perf}
          nameOf={nameOf}
          onAdd={() => setInquiryOpen(true)}
          channels={channels}
        />
      )}
      {tab === 'review' && <ReviewPanel kpi={kpi} platformRows={platformRows} contents={contents} channels={channels} />}

      {dialogs}
    </div>
  )
}

function Header({
  onSync,
  onExport,
  syncing,
  attrReady,
  onAttribution,
}: {
  onSync: () => void
  onExport: () => void
  syncing: boolean
  attrReady: boolean
  onAttribution: () => void
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h1 className="text-lg font-semibold">效果追踪</h1>
        <p className="text-xs text-muted-foreground">分发之后发生了什么：阅读、互动、询盘，以及下一轮该改什么</p>
      </div>
      <div className="flex items-center gap-2">
        <button
          className="uga-btn-secondary px-2.5 py-1.5 text-xs"
          onClick={onAttribution}
          title={attrReady ? '短链服务已配置' : '配置短链服务后才能统计点击'}
        >
          <Link2 className="h-3.5 w-3.5" />
          归因设置
          <span
            className={`ml-0.5 h-1.5 w-1.5 rounded-full ${attrReady ? 'bg-emerald-500' : 'bg-amber-400'}`}
          />
        </button>
        <button className="uga-btn-secondary px-2.5 py-1.5 text-xs" onClick={onExport}>
          <Download className="h-3.5 w-3.5" />
          导出
        </button>
        <button
          className="uga-btn-primary px-2.5 py-1.5 text-xs disabled:opacity-60"
          onClick={onSync}
          disabled={syncing}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? '取数中…' : '刷新数据'}
        </button>
      </div>
    </header>
  )
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof Gauge
  label: string
  value: string
  hint: string
}) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">{hint}</p>
    </div>
  )
}

function ContentTable({
  records,
  stats,
  nameOf,
  onManual,
  onCopyLink,
}: {
  records: ContentRecord[]
  stats: ReturnType<typeof contentStats>
  nameOf: (id: string) => string
  onManual: (contentId: string, platform: string) => void
  onCopyLink: (contentId: string, platform: string) => void
}) {
  const byId = new Map(records.map(r => [r.contentId, r]))
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <table className="w-full text-left text-xs">
        <thead className="bg-muted/50 text-[11px] text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">内容</th>
            <th className="px-3 py-2 font-medium">平台</th>
            <th className="px-3 py-2 text-right font-medium">阅读</th>
            <th className="px-3 py-2 text-right font-medium">互动</th>
            <th className="px-3 py-2 text-right font-medium">询盘</th>
            <th className="px-3 py-2 font-medium">趋势</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {stats.map(row => {
            const record = byId.get(row.contentId)
            const series = record ? Object.values(record.trend)[0]?.map(s => s.views || 0) || [] : []
            const targets = record?.targets || []
            return (
              <tr key={row.contentId} className="border-t">
                <td className="max-w-[260px] px-3 py-2">
                  <p className="truncate font-medium" title={row.title}>
                    {row.title}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {new Date(row.createdAt).toLocaleDateString('zh-CN')}
                    {record?.demo ? ' · 示例' : ''}
                  </p>
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    {targets.slice(0, 3).map(t => (
                      <button
                        key={t.platform}
                        onClick={() => onCopyLink(row.contentId, t.platform)}
                        className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] transition-colors hover:opacity-80 ${
                          t.urlKind === 'published'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-muted text-muted-foreground'
                        }`}
                        title={
                          t.urlKind === 'published'
                            ? `点击复制 ${nameOf(t.platform)} 的归因短链`
                            : `${nameOf(t.platform)} 是草稿 / 编辑器地址，点击仍可复制归因短链`
                        }
                      >
                        <Link2 className="h-2.5 w-2.5 opacity-60" />
                        {nameOf(t.platform)}
                      </button>
                    ))}
                    {targets.length > 3 && (
                      <span className="text-[10px] text-muted-foreground">+{targets.length - 3}</span>
                    )}
                  </div>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatCompact(row.views)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatCompact(row.interactions)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{row.inquiries || '—'}</td>
                <td className="px-3 py-2">
                  <Sparkline values={series} />
                </td>
                <td className="px-3 py-2 text-right">
                  {targets[0] ? (
                    <button
                      className="text-[11px] text-primary hover:underline"
                      onClick={() => onManual(row.contentId, targets[0].platform)}
                    >
                      填数
                    </button>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">无链接</span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {!stats.length && <p className="py-8 text-center text-xs text-muted-foreground">暂无内容</p>}
    </div>
  )
}

function InquiryList({
  inquiries,
  records,
  nameOf,
  onAdd,
  channels,
}: {
  inquiries: Inquiry[]
  records: ContentRecord[]
  nameOf: (id: string) => string
  onAdd: () => void
  channels: ReturnType<typeof channelBreakdown>
}) {
  const store = useInsightsStore()
  const titleOf = (contentId?: string) => records.find(r => r.contentId === contentId)?.title || '未关联内容'

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {channels.map(c => (
            <span key={c.channel} className="rounded bg-muted px-2 py-0.5 text-[10.5px] text-muted-foreground">
              {CHANNEL_LABEL[c.channel]} {c.count}
            </span>
          ))}
        </div>
        <button className="uga-btn-primary px-2.5 py-1.5 text-xs" onClick={onAdd}>
          <Plus className="h-3.5 w-3.5" />
          记一笔询盘
        </button>
      </div>

      <div className="divide-y rounded-xl border bg-card">
        {inquiries.map(item => (
          <div key={item.id} className="flex items-start gap-3 px-3 py-2.5">
            <span className="mt-0.5 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
              {CHANNEL_LABEL[item.channel]}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs">{item.text || '（无备注）'}</p>
              <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                {titleOf(item.contentId)}
                {item.platform ? ` · ${nameOf(item.platform)}` : ''}
                {item.code ? ` · 码 ${item.code}` : ''}
                {` · ${new Date(item.at).toLocaleDateString('zh-CN')}`}
              </p>
            </div>
            {item.amount ? (
              <span className="text-[11px] tabular-nums text-emerald-600">{formatCompact(item.amount)}</span>
            ) : null}
            <select
              value={item.stage}
              onChange={e => store.setInquiryStage(item.id, e.target.value as Inquiry['stage'])}
              className="rounded border bg-background px-1.5 py-0.5 text-[10.5px]"
            >
              {(Object.keys(STAGE_LABEL) as Inquiry['stage'][]).map(s => (
                <option key={s} value={s}>
                  {STAGE_LABEL[s]}
                </option>
              ))}
            </select>
            <button
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
              onClick={() => store.removeInquiry(item.id)}
              aria-label="删除"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
        {!inquiries.length && (
          <p className="py-8 text-center text-xs text-muted-foreground">
            还没有询盘。客户从评论/私信/表单进来时，记一笔并选上内容，才能算出哪个平台有效。
          </p>
        )}
      </div>
    </div>
  )
}

function ReviewPanel({
  kpi,
  platformRows,
  contents,
  channels,
}: {
  kpi: ReturnType<typeof summarize>
  platformRows: ReturnType<typeof byPlatform>
  contents: ReturnType<typeof contentStats>
  channels: ReturnType<typeof channelBreakdown>
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const actions = useMemo(() => parseNextActions(text), [text])

  const run = async () => {
    setBusy(true)
    setError('')
    setText('')
    try {
      const prompt = buildReviewPrompt({ kpi, platforms: platformRows, contents, channels, days: 14 })
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: {
          type: 'chat',
          system: '你是内容增长顾问，只依据给定数据下结论，数据不足就直说，不编造趋势。',
          messages: [{ role: 'user', content: prompt }],
        },
      })
      if (!response?.ok) throw new Error(response?.error || '生成失败')
      setText(String(response.data))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3">
        <div>
          <p className="text-xs font-medium">让 AI 复盘这一轮</p>
          <p className="text-[10.5px] text-muted-foreground">
            会把当前 KPI、分平台与询盘渠道一起发给模型，产出结论与下一轮动作
          </p>
        </div>
        <button className="uga-btn-primary px-2.5 py-1.5 text-xs disabled:opacity-60" onClick={run} disabled={busy}>
          <Sparkles className={`h-3.5 w-3.5 ${busy ? 'animate-pulse' : ''}`} />
          {busy ? '分析中…' : '生成复盘'}
        </button>
      </div>

      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-[11px] text-red-600">{error}</div>}

      {!text && !busy && (
        <div className="rounded-xl border bg-card p-8 text-center text-xs text-muted-foreground">
          还没有复盘结论。数据够了就点「生成复盘」，会得到 结论 / 问题 / 下一轮动作 三段。
        </div>
      )}

      {text && (
        <>
          <article
            className="prose-sm max-w-none rounded-xl border bg-card p-4 text-xs leading-relaxed [&_h2]:mt-3 [&_h2]:text-sm [&_h2]:font-semibold [&_li]:ml-4 [&_li]:list-disc [&_p]:my-1.5"
            dangerouslySetInnerHTML={{ __html: renderMarkdownLite(text) }}
          />
          {actions.length > 0 && (
            <div className="rounded-xl border bg-card p-3">
              <p className="mb-2 flex items-center gap-1 text-xs font-medium">
                <ArrowUpRight className="h-3.5 w-3.5 text-primary" />
                下一轮选题
              </p>
              <ul className="space-y-1.5">
                {actions.map(action => (
                  <li key={action} className="flex items-center gap-2 text-[11px]">
                    <span className="h-1 w-1 rounded-full bg-primary" />
                    <span className="flex-1">{action}</span>
                    <button
                      className="text-[10px] text-primary hover:underline"
                      onClick={() => navigator.clipboard.writeText(action).catch(() => {})}
                    >
                      复制
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function ManualMetricsDialog({
  target,
  name,
  onClose,
}: {
  target: { contentId: string; platform: string }
  name: string
  onClose: () => void
}) {
  const save = useInsightsStore(s => s.saveManualMetrics)
  const [views, setViews] = useState('')
  const [likes, setLikes] = useState('')
  const [comments, setComments] = useState('')

  const submit = async () => {
    const num = (v: string) => (v.trim() === '' ? undefined : Number(v))
    await save(target.contentId, target.platform, {
      views: num(views),
      likes: num(likes),
      comments: num(comments),
    })
    onClose()
  }

  return (
    <Modal title={`手动填数 · ${name}`} onClose={onClose}>
      <p className="mb-3 text-[11px] text-muted-foreground">
        这个平台没有可用的公开接口，填一次就会进增长曲线。
      </p>
      {[
        ['阅读 / 播放', views, setViews],
        ['点赞', likes, setLikes],
        ['评论', comments, setComments],
      ].map(([label, value, setter]) => (
        <label key={label as string} className="mb-2 block text-[11px]">
          <span className="text-muted-foreground">{label as string}</span>
          <input
            className="uga-input mt-1 font-mono text-xs"
            inputMode="numeric"
            value={value as string}
            onChange={e => (setter as (v: string) => void)(e.target.value)}
            placeholder="0"
          />
        </label>
      ))}
      <div className="mt-3 flex gap-2">
        <button className="uga-btn-secondary flex-1 py-1.5 text-xs" onClick={onClose}>
          取消
        </button>
        <button className="uga-btn-primary flex-1 py-1.5 text-xs" onClick={submit}>
          保存
        </button>
      </div>
    </Modal>
  )
}

function InquiryDialog({
  records,
  nameOf,
  onClose,
}: {
  records: ContentRecord[]
  nameOf: (id: string) => string
  onClose: () => void
}) {
  const add = useInsightsStore(s => s.addInquiry)
  const [contentId, setContentId] = useState(records[0]?.contentId || '')
  const [platform, setPlatform] = useState('')
  const [channel, setChannel] = useState<Inquiry['channel']>('dm')
  const [text, setText] = useState('')
  const [amount, setAmount] = useState('')
  const [stage, setStage] = useState<Inquiry['stage']>('new')

  const platforms = records.find(r => r.contentId === contentId)?.targets || []

  const submit = async () => {
    await add({
      contentId: contentId || undefined,
      platform: platform || undefined,
      channel,
      text: text.trim() || undefined,
      amount: amount ? Number(amount) : undefined,
      stage,
    })
    onClose()
  }

  return (
    <Modal title="记一笔询盘" onClose={onClose}>
      <label className="mb-2 block text-[11px]">
        <span className="text-muted-foreground">关联内容</span>
        <select
          className="uga-input mt-1 text-xs"
          value={contentId}
          onChange={e => {
            setContentId(e.target.value)
            setPlatform('')
          }}
        >
          <option value="">不关联</option>
          {records.map(r => (
            <option key={r.contentId} value={r.contentId}>
              {r.title}
            </option>
          ))}
        </select>
      </label>
      <div className="mb-2 grid grid-cols-2 gap-2">
        <label className="block text-[11px]">
          <span className="text-muted-foreground">来源平台</span>
          <select className="uga-input mt-1 text-xs" value={platform} onChange={e => setPlatform(e.target.value)}>
            <option value="">未指定</option>
            {platforms.map(t => (
              <option key={t.platform} value={t.platform}>
                {nameOf(t.platform)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[11px]">
          <span className="text-muted-foreground">渠道</span>
          <select
            className="uga-input mt-1 text-xs"
            value={channel}
            onChange={e => setChannel(e.target.value as Inquiry['channel'])}
          >
            {(Object.keys(CHANNEL_LABEL) as Inquiry['channel'][]).map(c => (
              <option key={c} value={c}>
                {CHANNEL_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="mb-2 block text-[11px]">
        <span className="text-muted-foreground">内容 / 备注</span>
        <input
          className="uga-input mt-1 text-xs"
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="客户问了什么"
        />
      </label>
      <div className="mb-2 grid grid-cols-2 gap-2">
        <label className="block text-[11px]">
          <span className="text-muted-foreground">阶段</span>
          <select
            className="uga-input mt-1 text-xs"
            value={stage}
            onChange={e => setStage(e.target.value as Inquiry['stage'])}
          >
            {(Object.keys(STAGE_LABEL) as Inquiry['stage'][]).map(s => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[11px]">
          <span className="text-muted-foreground">金额（可选）</span>
          <input
            className="uga-input mt-1 font-mono text-xs"
            inputMode="numeric"
            value={amount}
            onChange={e => setAmount(e.target.value)}
            placeholder="0"
          />
        </label>
      </div>
      <div className="mt-3 flex gap-2">
        <button className="uga-btn-secondary flex-1 py-1.5 text-xs" onClick={onClose}>
          取消
        </button>
        <button className="uga-btn-primary flex-1 py-1.5 text-xs" onClick={submit}>
          保存
        </button>
      </div>
    </Modal>
  )
}

function AttributionDialog({
  initial,
  onClose,
  onSaved,
}: {
  initial: AttributionSettings
  onClose: () => void
  onSaved: (next: AttributionSettings) => void
}) {
  const [form, setForm] = useState<AttributionSettings>(initial)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  const patch = (next: Partial<AttributionSettings>) => {
    setForm(prev => ({ ...prev, ...next }))
    setResult(null)
  }

  const test = async () => {
    setTesting(true)
    setResult(null)
    const res = await pingAttribution(form)
    setResult({ ok: res.ok, text: res.ok ? '连接正常，令牌有效' : res.error || '连接失败' })
    setTesting(false)
  }

  const submit = async () => {
    await saveAttributionSettings(form)
    onSaved({ ...form, origin: form.origin.replace(/\/+$/, '') })
    onClose()
  }

  return (
    <Modal title="归因短链设置" onClose={onClose}>
      <p className="mb-3 text-[11px] leading-relaxed text-muted-foreground">
        部署好 Cloudflare Worker 后填这里。填了才能统计点击；不填就走普通 UTM 链接，功能仍可用。
        令牌只存在本机浏览器，不会随扩展分发；给他人使用时每人单独发一个，便于单独吊销。
      </p>

      <label className="mb-2 block text-[11px]">
        <span className="text-muted-foreground">短链站点</span>
        <input
          className="uga-input mt-1 font-mono text-xs"
          value={form.origin}
          onChange={e => patch({ origin: e.target.value })}
          placeholder="https://go.ugooto-ai.com"
          spellCheck={false}
        />
      </label>

      <label className="mb-2 block text-[11px]">
        <span className="flex items-center gap-1 text-muted-foreground">
          <KeyRound className="h-3 w-3" />
          登记令牌（UG_TOKEN）
        </span>
        <input
          className="uga-input mt-1 font-mono text-xs"
          type="password"
          value={form.token}
          onChange={e => patch({ token: e.target.value })}
          placeholder="Worker 里设置的 UG_TOKEN"
          spellCheck={false}
        />
      </label>

      <label className="mb-2 block text-[11px]">
        <span className="text-muted-foreground">文章末尾 CTA 落地页（只能是官网域名）</span>
        <input
          className="uga-input mt-1 font-mono text-xs"
          value={form.landingUrl}
          onChange={e => patch({ landingUrl: e.target.value })}
          placeholder="https://www.ugooto.cn/"
          spellCheck={false}
        />
      </label>

      <label className="mb-2 flex items-center gap-2 text-[11px]">
        <input
          type="checkbox"
          checked={form.enabled}
          onChange={e => patch({ enabled: e.target.checked })}
          className="h-3.5 w-3.5 accent-emerald-600"
        />
        <span>发布后自动登记短链</span>
      </label>

      {result && (
        <p className={`mb-2 rounded px-2 py-1.5 text-[11px] ${result.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
          {result.text}
        </p>
      )}

      <div className="mt-3 flex gap-2">
        <button className="uga-btn-secondary flex-1 py-1.5 text-xs" onClick={test} disabled={testing}>
          {testing ? '测试中…' : '测试连接'}
        </button>
        <button className="uga-btn-primary flex-1 py-1.5 text-xs" onClick={submit}>
          保存
        </button>
      </div>
    </Modal>
  )
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-sm rounded-xl border bg-card p-4 shadow-2xl">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-sm font-semibold">{title}</p>
          <button className="uga-btn-ghost p-1 text-xs" onClick={onClose}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
