import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  ArrowRight,
  CalendarClock,
  Flame,
  FolderKanban,
  GalleryHorizontal,
  KeyRound,
  Lightbulb,
  Loader2,
  PenLine,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import {
  isLocalToolPlatform,
  type ContentProject,
  type HotBoard,
  type MetricSnapshotRecord,
  type PublishJob,
  type TopicIdea,
} from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { listProjects } from '../../lib/content/project-service'
import { listJobs } from '../../lib/db/jobs'
import { listSnapshots } from '../../lib/db/metrics'
import { listTopicIdeas } from '../../lib/db/topic-ideas'
import { getAISettings, isAIReady } from '../../lib/ai-settings'
import { buildPlatformData, greetingOf } from '../lib/dashboard'
import { CosmicHeroBackground } from '../components/CosmicHeroBackground'
import { fetchHotBoards } from '../../lib/hotlist/service'
import { formatRelative } from '../lib/format'

const QUICK_ACTIONS: Array<{ label: string; to: string; icon: typeof PenLine; hint: string }> = [
  { label: '开始创作', to: '/workspace', icon: PenLine, hint: '爆款文章' },
  { label: '图文卡片', to: '/workspace?mode=imagetext', icon: GalleryHorizontal, hint: '爆款图文' },
  { label: '找选题', to: '/workspace?tab=topics', icon: Lightbulb, hint: '热点雷达' },
  { label: '去发布', to: '/publish', icon: Send, hint: '草稿与队列' },
  { label: '看效果', to: '/growth', icon: TrendingUp, hint: '增长复盘' },
  { label: '配模型', to: '/settings?tab=ai', icon: Settings2, hint: '官方鱼骨API' },
]

function compactTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function contentBadge(project: ContentProject): string {
  if (project.type === 'imagetext') {
    const pages = project.master.imageText?.pages?.length || 0
    return pages ? `${pages} 页` : '图文'
  }
  return '1 篇'
}

/**
 * 总控台（v5）：一屏看清「今天写什么、排了什么、攒了什么、效果如何」
 *
 * 数据全部来自本机：ContentProject / PublishJob / 指标快照 / 定时任务 / 平台登录态，
 * 热点来自公开热榜（失败时回缓存或显示重试，不阻塞其它板块）。
 * 选题库与日历属于后续「热点雷达 / 爆款文章」模块，这里先留出位置与空态。
 */
export function DashboardPage() {
  const navigate = useNavigate()
  const platforms = useConsoleStore(state => state.platforms)
  const scheduledJobs = useConsoleStore(state => state.scheduledJobs)
  const refreshScheduledJobs = useConsoleStore(state => state.refreshScheduledJobs)

  const [projects, setProjects] = useState<ContentProject[]>([])
  const [jobs, setJobs] = useState<PublishJob[]>([])
  const [snapshots, setSnapshots] = useState<MetricSnapshotRecord[]>([])
  const [topics, setTopics] = useState<TopicIdea[]>([])
  const [loaded, setLoaded] = useState(false)
  const [aiReady, setAiReady] = useState(false)
  const [hotBoards, setHotBoards] = useState<HotBoard[]>([])
  const [hotLoading, setHotLoading] = useState(true)
  const [activePlatform, setActivePlatform] = useState('')

  const loadLocal = useCallback(async () => {
    const [projectList, jobList, snapList, topicList] = await Promise.all([
      listProjects().catch(() => [] as ContentProject[]),
      listJobs().catch(() => [] as PublishJob[]),
      listSnapshots().catch(() => [] as MetricSnapshotRecord[]),
      listTopicIdeas().catch(() => [] as TopicIdea[]),
    ])
    setProjects(projectList)
    setJobs(jobList)
    setSnapshots(snapList)
    setTopics(topicList)
    setLoaded(true)
  }, [])

  const refreshHot = useCallback(async (force = false) => {
    setHotLoading(true)
    try {
      const boards = await fetchHotBoards(undefined, { force })
      setHotBoards(boards)
    } finally {
      setHotLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadLocal()
    void refreshHot(false)
    refreshScheduledJobs().catch(() => undefined)
    getAISettings()
      .then(settings => setAiReady(settings.enabled && isAIReady(settings)))
      .catch(() => setAiReady(false))
  }, [loadLocal, refreshHot, refreshScheduledJobs])

  const platformData = useMemo(
    () => buildPlatformData({ projects, jobs, snapshots }),
    [projects, jobs, snapshots]
  )

  useEffect(() => {
    setActivePlatform(prev =>
      prev && platformData.some(row => row.platform === prev) ? prev : platformData[0]?.platform || ''
    )
  }, [platformData])

  const platformName = useCallback(
    (id: string) => platforms.find(p => p.id === id)?.name || id,
    [platforms]
  )

  // 登录态分母口径与侧边栏一致：CMS 站点与本地工具不算平台
  const countedPlatforms = platforms.filter(p => p.sourceType !== 'cms' && !isLocalToolPlatform(p.id))
  const authedCount = countedPlatforms.filter(p => p.isAuthenticated).length
  const platformCount = countedPlatforms.length

  const upcoming = useMemo(
    () =>
      scheduledJobs
        .filter(job => job.publishAt >= Date.now())
        .sort((a, b) => a.publishAt - b.publishAt),
    [scheduledJobs]
  )
  const todoTopics = useMemo(
    () => topics.filter(topic => topic.status === 'todo').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
    [topics]
  )
  const selectedRow = platformData.find(row => row.platform === activePlatform) || platformData[0] || null
  const greeting = greetingOf(new Date().getHours())

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-4">
      {/* 主视觉问候区 */}
      <section className="uga-hero px-6 py-6 sm:px-7 sm:py-7">
        <CosmicHeroBackground />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-xl">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-sky-100/70">
              {new Date().getMonth() + 1} 月 {new Date().getDate()} 日 · 内容工作台
            </p>
            <h1 className="mt-1.5 text-[26px] font-semibold leading-tight tracking-tight">
              {greeting}，今天写点什么？
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-sky-50/80">
              {aiReady
                ? '一切就绪。从热点到发布，一站式搞定今天的内容。'
                : 'AI 还没配置好，先去「设置 → AI 设置」补全 Key；创作、知识库与发布可以先正常用。'}
            </p>
          </div>
          {!aiReady && (
            <button
              className="uga-glass uga-glass-hover inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-white"
              onClick={() => navigate('/settings?tab=ai')}
            >
              <Sparkles className="h-3.5 w-3.5" /> 去配置 AI
            </button>
          )}
        </div>

        {/* 快捷入口 */}
        <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {QUICK_ACTIONS.map(action => {
            const Icon = action.icon
            return (
              <button
                key={action.label}
                className="uga-glass uga-glass-hover group flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-left"
                onClick={() => navigate(action.to)}
              >
                <span className="uga-icon-tile-solid transition-transform group-hover:scale-105">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-white">{action.label}</span>
                  <span className="block truncate text-[10px] text-sky-100/65">{action.hint}</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* 四个统计卡 */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard icon={Lightbulb} label="待做选题" value={String(todoTopics.length)} hint="选题库 · 待做" onClick={() => navigate('/workspace?tab=topics')} />
        <StatCard icon={CalendarClock} label="待发排期" value={String(upcoming.length)} hint="定时任务" onClick={() => navigate('/publish')} />
        <StatCard icon={FolderKanban} label="内容项目" value={String(projects.length)} hint="全部在本地" onClick={() => navigate('/workspace')} />
        <StatCard icon={KeyRound} label="已登录账号" value={`${authedCount}/${platformCount}`} hint="平台 Cookie 实测" onClick={() => navigate('/settings?tab=platforms')} />
      </section>

      {/* 热点 / 选题 / 排期 */}
      <section className="grid gap-3 lg:grid-cols-3">
        <div className="uga-card flex flex-col p-5">
          <div className="uga-panel-head mb-3">
            <h2 className="uga-section-title">
              <span className="uga-icon-tile h-7 w-7 rounded-lg">
                <Flame className="h-3.5 w-3.5 text-orange-500" />
              </span>
              今日热点
            </h2>
            <button
              className="uga-muted-link disabled:opacity-50"
              onClick={() => void refreshHot(true)}
              disabled={hotLoading}
              title="刷新热点"
            >
              <RefreshCw className={`h-3 w-3 ${hotLoading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
          {hotLoading && hotBoards.length === 0 ? (
            <p className="flex flex-1 items-center justify-center py-6 text-[11px] text-muted-foreground">
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> 正在获取热点…
            </p>
          ) : hotBoards.every(board => board.items.length === 0) ? (
            <div className="uga-empty flex-1 items-start text-left">
              <span>热点源暂时不可用，稍后再试。</span>
              <button className="uga-link" onClick={() => void refreshHot(true)}>
                重新获取
              </button>
            </div>
          ) : (
            <div className="flex-1 space-y-3">
              {hotBoards
                .filter(board => board.items.length > 0)
                .slice(0, 3)
                .map(board => (
                  <div key={board.platform}>
                    <div className="mb-1 flex items-center justify-between text-[10.5px] text-muted-foreground">
                      <span className="flex items-center gap-1.5 font-medium text-foreground/80">
                        <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                        {board.name}
                      </span>
                      {board.stale && <span className="uga-chip-amber px-1.5 py-0 text-[10px]" title={board.error}>缓存</span>}
                    </div>
                    <ul className="space-y-0.5">
                      {board.items.slice(0, 3).map(item => (
                        <li key={`${board.platform}-${item.rank}`}>
                          <button
                            className="uga-row w-full items-start gap-2 px-1.5 py-1.5 text-left text-xs leading-snug"
                            onClick={() =>
                              navigate(`/workspace?tab=write&topic=${encodeURIComponent(item.title)}&hot=${board.platform}:${item.rank}`)
                            }
                            title={item.url ? `${item.title} · 点此带入创作` : '点此带入创作'}
                          >
                            <span
                              className={`mt-0.5 w-4 flex-shrink-0 text-center text-[10px] font-semibold tabular-nums ${
                                item.rank <= 3 ? 'text-primary' : 'text-muted-foreground'
                              }`}
                            >
                              {item.rank}
                            </span>
                            <span className="line-clamp-1 min-w-0 flex-1">{item.title}</span>
                            {item.heat && <span className="flex-shrink-0 text-[10px] text-muted-foreground">{item.heat}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </div>
          )}
          <div className="mt-3 flex justify-end border-t pt-2">
            <button
              className="uga-link inline-flex items-center gap-0.5 text-[11px]"
              onClick={() => navigate('/workspace?tab=topics')}
              title="前往热点雷达看全部平台热点"
            >
              更多热点
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="uga-card flex flex-col p-5">
          <div className="uga-panel-head mb-3">
            <h2 className="uga-section-title">
              <span className="uga-icon-tile h-7 w-7 rounded-lg">
                <Lightbulb className="h-3.5 w-3.5" />
              </span>
              选题库 · 待做
            </h2>
            <span className="uga-chip">{todoTopics.length} 条</span>
          </div>
          {todoTopics.length === 0 ? (
            <div className="uga-empty flex-1 items-start text-left">
              <p>还没攒选题。去「找选题」从热点里收藏，或让 AI 推荐几个。</p>
              <button className="uga-link" onClick={() => navigate('/workspace?tab=topics')}>
                去找选题 →
              </button>
            </div>
          ) : (
            <ul className="flex-1 space-y-0.5">
              {todoTopics.slice(0, 3).map(item => (
                <li key={item.id}>
                  <button
                    className="uga-row w-full items-start gap-2 px-1.5 py-1.5 text-left text-xs"
                    onClick={() => navigate('/workspace?tab=topics')}
                    title={item.title}
                  >
                    <span className="mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-gradient-to-br from-primary to-skydeep" />
                    <span className="line-clamp-1 min-w-0 flex-1">{item.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="uga-card flex flex-col p-5">
          <div className="uga-panel-head mb-3">
            <h2 className="uga-section-title">
              <span className="uga-icon-tile h-7 w-7 rounded-lg">
                <CalendarClock className="h-3.5 w-3.5" />
              </span>
              近期排期
            </h2>
            <button className="uga-muted-link" onClick={() => navigate('/publish')}>
              发布 <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          {upcoming.length === 0 ? (
            <div className="uga-empty flex-1 items-start text-left">
              <p>暂无排期，去「发布」给内容安排一个定时任务吧。</p>
            </div>
          ) : (
            <ul className="flex-1 space-y-1">
              {upcoming.slice(0, 4).map(job => (
                <li key={job.id} className="uga-row gap-2 px-1.5 py-2 text-xs">
                  <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                    <CalendarClock className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate" title={job.title}>{job.title || '未命名内容'}</span>
                  <span className="flex-shrink-0 text-[10.5px] text-muted-foreground tabular-nums">{compactTime(job.publishAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* 最近产物 / 创作数据 */}
      <section className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="uga-card flex flex-col p-5">
          <div className="uga-panel-head mb-3">
            <h2 className="uga-section-title">
              <span className="uga-icon-tile h-7 w-7 rounded-lg">
                <FolderKanban className="h-3.5 w-3.5" />
              </span>
              最近产物
            </h2>
            <button className="uga-muted-link" onClick={() => navigate('/workspace')}>
              内容库 <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          {!loaded ? (
            <p className="py-6 text-center"><Loader2 className="mx-auto h-4 w-4 animate-spin text-muted-foreground" /></p>
          ) : projects.length === 0 ? (
            <div className="uga-empty flex-1 items-start text-left">
              <p>还没有内容项目。去「创作」输入一个主题，生成第一条内容。</p>
            </div>
          ) : (
            <ul className="space-y-0.5">
              {projects.slice(0, 4).map(project => (
                <li key={project.id}>
                  <button
                    className="uga-row w-full gap-2 px-1.5 py-2 text-left text-xs"
                    onClick={() => navigate(`/project/${project.id}`)}
                  >
                    <span
                      className={`flex-shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                        project.type === 'imagetext' ? 'bg-rose-50 text-rose-700' : 'uga-badge-ocean'
                      }`}
                    >
                      {project.type === 'imagetext' ? '图文' : '长文'}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{project.title || '未命名内容'}</span>
                    <span className="flex-shrink-0 text-[10.5px] text-muted-foreground">{contentBadge(project)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="uga-card flex flex-col p-5">
          <div className="uga-panel-head mb-3">
            <h2 className="uga-section-title">
              <span className="uga-icon-tile h-7 w-7 rounded-lg">
                <Activity className="h-3.5 w-3.5" />
              </span>
              创作数据
            </h2>
            <div className="flex items-center gap-3">
              <button
                className="uga-muted-link"
                onClick={() => {
                  void loadLocal()
                }}
                title="刷新本机数据"
              >
                <RefreshCw className="h-3 w-3" /> 刷新
              </button>
              <button className="uga-muted-link" onClick={() => navigate('/growth')}>
                增长 <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          {platformData.length === 0 ? (
            <div className="uga-empty flex-1 items-start text-left">
              <p>还没有已发布内容的数据。发布后在「增长」里刷新指标或手填回填，这里会显示各平台的阅读、互动与近 7 日变化。</p>
              <button className="uga-link" onClick={() => navigate('/growth')}>
                去增长页看看 →
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {platformData.slice(0, 6).map(row => {
                  const active = row.platform === (selectedRow?.platform || '')
                  return (
                    <button
                      key={row.platform}
                      className={active ? 'uga-pill-active' : 'uga-pill'}
                      onClick={() => setActivePlatform(row.platform)}
                    >
                      {platformName(row.platform)}
                    </button>
                  )
                })}
              </div>

              {selectedRow && (
                <div className="mt-4 grid flex-1 gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="grid grid-cols-3 gap-2">
                    <MiniStat label="阅读" value={selectedRow.views} />
                    <MiniStat label="互动" value={selectedRow.interactions} />
                    <MiniStat label="发布" value={selectedRow.contents} />
                  </div>
                  <div className="rounded-xl border bg-muted/25 px-3 py-2.5">
                    <p className="text-[10.5px] text-muted-foreground">近 7 日 · 环比</p>
                    <p
                      className={`mt-1 text-lg font-semibold tabular-nums ${
                        selectedRow.delta7d === null
                          ? 'text-muted-foreground'
                          : selectedRow.delta7d >= 0
                            ? 'text-emerald-600'
                            : 'text-rose-600'
                      }`}
                    >
                      {selectedRow.delta7d === null
                        ? '—'
                        : `${selectedRow.delta7d >= 0 ? '+' : ''}${selectedRow.delta7d}`}
                    </p>
                    <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
                      {selectedRow.delta7d === null
                        ? '该平台还缺少 7 天前的快照，多采集几次后可比'
                        : `较 7 天前的阅读变化（${platformName(selectedRow.platform)}）`}
                    </p>
                  </div>
                  <div className="rounded-xl border bg-muted/25 px-3 py-2.5">
                    <p className="text-[10.5px] text-muted-foreground">最新发布</p>
                    {selectedRow.latestTitle ? (
                      <>
                        <p className="mt-1 line-clamp-1 text-xs font-medium" title={selectedRow.latestTitle}>
                          {selectedRow.latestTitle}
                        </p>
                        <p className="mt-1 text-[10.5px] text-muted-foreground">
                          {selectedRow.latestAt ? formatRelative(selectedRow.latestAt) : ''}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 text-xs text-muted-foreground">暂无发布记录</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  )
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  onClick,
}: {
  icon: typeof Lightbulb
  label: string
  value: string
  hint: string
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="uga-card uga-card-hover flex w-full flex-col items-start p-4 text-left"
    >
      <div className="flex w-full items-start justify-between">
        <span className="uga-icon-tile">
          <Icon className="h-4 w-4" />
        </span>
        <span className="text-[10px] text-muted-foreground/70">{hint}</span>
      </div>
      <div className="uga-kpi-value mt-3">{value}</div>
      <div className="uga-kpi-label mt-1">{label}</div>
    </button>
  )
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border bg-muted/25 px-2.5 py-2.5">
      <div className="truncate text-lg font-semibold leading-none tabular-nums">{value}</div>
      <div className="mt-2 text-[10.5px] text-muted-foreground">{label}</div>
    </div>
  )
}
