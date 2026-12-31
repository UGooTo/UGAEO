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
import { fetchHotBoards } from '../../lib/hotlist/service'
import { formatRelative } from '../lib/format'

const QUICK_ACTIONS: Array<{ label: string; to: string; icon: typeof PenLine }> = [
  { label: '开始创作', to: '/workspace', icon: PenLine },
  { label: '图文卡片', to: '/workspace?mode=imagetext', icon: GalleryHorizontal },
  { label: '找选题', to: '/workspace?tab=topics', icon: Lightbulb },
  { label: '去发布', to: '/publish', icon: Send },
  { label: '看效果', to: '/growth', icon: TrendingUp },
  { label: '配模型', to: '/settings', icon: Settings2 },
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
    <div className="mx-auto w-full max-w-[1120px] space-y-4">
      {/* 问候 */}
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold leading-tight">{greeting} 👋</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {aiReady
              ? '一切就绪。从热点到发布，一站式搞定今天的内容。'
              : 'AI 还没配置好，先去「设置 → AI 设置」补全 Key；创作、知识库与发布可以先正常用。'}
          </p>
        </div>
        {!aiReady && (
          <button className="uga-btn-secondary px-3 py-1.5 text-xs" onClick={() => navigate('/settings')}>
            <Sparkles className="h-3.5 w-3.5" /> 去配置 AI
          </button>
        )}
      </section>

      {/* 快捷入口 */}
      <section className="flex flex-wrap gap-2">
        {QUICK_ACTIONS.map(action => {
          const Icon = action.icon
          return (
            <button
              key={action.label}
              className="flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs text-foreground transition-colors hover:bg-muted/60"
              onClick={() => navigate(action.to)}
            >
              <Icon className="h-3.5 w-3.5 text-primary" />
              {action.label}
            </button>
          )
        })}
      </section>

      {/* 四个统计卡 */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard icon={Lightbulb} label="待做选题" value={String(todoTopics.length)} hint="选题库 · 待做" />
        <StatCard icon={CalendarClock} label="待发排期" value={String(upcoming.length)} hint="定时任务" />
        <StatCard icon={FolderKanban} label="内容项目" value={String(projects.length)} hint="全部在本地" />
        <StatCard icon={KeyRound} label="已登录账号" value={`${authedCount}/${platformCount}`} hint="平台 Cookie 实测" />
      </section>

      {/* 热点 / 选题 / 排期 */}
      <section className="grid gap-3 lg:grid-cols-3">
        <div className="uga-card flex flex-col p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-medium">
              <Flame className="h-4 w-4 text-orange-500" />
              今日热点
            </h2>
            <button
              className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50"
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
            <div className="flex flex-1 flex-col items-start justify-center gap-1.5 py-4 text-[11px] leading-relaxed text-muted-foreground">
              <span>热点源暂时不可用，稍后再试。</span>
              <button className="text-primary hover:underline" onClick={() => void refreshHot(true)}>
                重新获取
              </button>
            </div>
          ) : (
            <div className="flex-1 space-y-2.5">
              {hotBoards
                .filter(board => board.items.length > 0)
                .slice(0, 3)
                .map(board => (
                  <div key={board.platform}>
                    <div className="mb-1 flex items-center justify-between text-[10.5px] text-muted-foreground">
                      <span>{board.name}</span>
                      {board.stale && <span title={board.error}>缓存</span>}
                    </div>
                    <ul className="space-y-1">
                      {board.items.slice(0, 3).map(item => (
                        <li key={`${board.platform}-${item.rank}`}>
                          <button
                            className="flex w-full items-start gap-1.5 text-left text-xs leading-snug hover:text-primary"
                            onClick={() =>
                              navigate(`/workspace?tab=write&topic=${encodeURIComponent(item.title)}&hot=${board.platform}:${item.rank}`)
                            }
                            title={item.url ? `${item.title} · 点此带入创作` : '点此带入创作'}
                          >
                            <span className="mt-0.5 w-3 flex-shrink-0 text-[10px] text-muted-foreground tabular-nums">{item.rank}</span>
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
        </div>

        <div className="uga-card flex flex-col p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-medium">
              <Lightbulb className="h-4 w-4 text-primary" />
              选题库 · 待做
            </h2>
            <span className="text-[11px] text-muted-foreground">{todoTopics.length} 条</span>
          </div>
          {todoTopics.length === 0 ? (
            <div className="flex flex-1 flex-col items-start justify-center gap-2 py-4 text-[11px] leading-relaxed text-muted-foreground">
              <p>还没攒选题。去「找选题」从热点里收藏，或让 AI 推荐几个。</p>
              <button className="text-primary hover:underline" onClick={() => navigate('/workspace?tab=topics')}>
                去找选题 →
              </button>
            </div>
          ) : (
            <ul className="flex-1 space-y-1">
              {todoTopics.slice(0, 3).map(item => (
                <li key={item.id}>
                  <button
                    className="flex w-full items-start gap-1.5 rounded-lg px-1.5 py-1.5 text-left text-xs hover:bg-muted/60"
                    onClick={() => navigate('/workspace?tab=topics')}
                    title={item.title}
                  >
                    <span className="mt-0.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-primary" />
                    <span className="line-clamp-1 min-w-0 flex-1">{item.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="uga-card flex flex-col p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-medium">
              <CalendarClock className="h-4 w-4 text-primary" />
              近期排期
            </h2>
            <button className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground" onClick={() => navigate('/publish')}>
              发布 <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          {upcoming.length === 0 ? (
            <div className="flex flex-1 flex-col items-start justify-center gap-2 py-4 text-[11px] leading-relaxed text-muted-foreground">
              <p>暂无排期，去「发布」给内容安排一个定时任务吧。</p>
            </div>
          ) : (
            <ul className="flex-1 space-y-1.5">
              {upcoming.slice(0, 4).map(job => (
                <li key={job.id} className="flex items-center gap-2 text-xs">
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
        <div className="uga-card flex flex-col p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-medium">
              <FolderKanban className="h-4 w-4 text-primary" />
              最近产物
            </h2>
            <button className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground" onClick={() => navigate('/workspace')}>
              内容库 <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          {!loaded ? (
            <p className="py-6 text-center"><Loader2 className="mx-auto h-4 w-4 animate-spin text-muted-foreground" /></p>
          ) : projects.length === 0 ? (
            <div className="flex flex-1 flex-col items-start justify-center gap-2 py-4 text-[11px] leading-relaxed text-muted-foreground">
              <p>还没有内容项目。去「创作」输入一个主题，生成第一条内容。</p>
            </div>
          ) : (
            <ul className="space-y-1">
              {projects.slice(0, 4).map(project => (
                <li key={project.id}>
                  <button
                    className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left text-xs hover:bg-muted/60"
                    onClick={() => navigate(`/project/${project.id}`)}
                  >
                    <span
                      className={`flex-shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
                        project.type === 'imagetext' ? 'bg-rose-50 text-rose-700' : 'bg-sky-50 text-sky-700'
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

        <div className="uga-card flex flex-col p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-medium">
              <Activity className="h-4 w-4 text-primary" />
              创作数据
            </h2>
            <div className="flex items-center gap-2">
              <button
                className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => {
                  void loadLocal()
                }}
                title="刷新本机数据"
              >
                <RefreshCw className="h-3 w-3" /> 刷新
              </button>
              <button className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground" onClick={() => navigate('/growth')}>
                增长 <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          {platformData.length === 0 ? (
            <div className="flex flex-1 flex-col items-start justify-center gap-2 py-6 text-[11px] leading-relaxed text-muted-foreground">
              <p>还没有已发布内容的数据。发布后在「增长」里刷新指标或手填回填，这里会显示各平台的阅读、互动与近 7 日变化。</p>
              <button className="text-primary hover:underline" onClick={() => navigate('/growth')}>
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
                      className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                        active
                          ? 'border-primary/50 bg-primary/10 text-primary'
                          : 'text-muted-foreground hover:bg-muted/60'
                      }`}
                      onClick={() => setActivePlatform(row.platform)}
                    >
                      {platformName(row.platform)}
                    </button>
                  )
                })}
              </div>

              {selectedRow && (
                <div className="mt-3 grid flex-1 gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="grid grid-cols-3 gap-2">
                    <MiniStat label="阅读" value={selectedRow.views} />
                    <MiniStat label="互动" value={selectedRow.interactions} />
                    <MiniStat label="发布" value={selectedRow.contents} />
                  </div>
                  <div>
                    <p className="text-[10.5px] text-muted-foreground">近 7 日 · 环比</p>
                    <p className="mt-1 text-sm font-medium tabular-nums">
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
                  <div>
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
}: {
  icon: typeof Lightbulb
  label: string
  value: string
  hint: string
}) {
  return (
    <div className="uga-card p-4">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <div className="mt-3 text-2xl font-semibold leading-none tabular-nums">{value}</div>
      <div className="mt-1.5 text-[11px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-[10.5px] text-muted-foreground/70">{hint}</div>
    </div>
  )
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-background px-2 py-2">
      <div className="truncate text-lg font-semibold leading-none tabular-nums">{value}</div>
      <div className="mt-1.5 text-[10.5px] text-muted-foreground">{label}</div>
    </div>
  )
}
