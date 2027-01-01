import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, Loader2, RefreshCw, Send, XCircle } from 'lucide-react'
import type { ContentProject, PublishJob } from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { listProjects } from '../../lib/content/project-service'
import { publishProject } from '../../lib/content/publish-service'
import { listJobs } from '../../lib/db/jobs'
import { formatDate, formatRelative } from '../lib/format'

type Filter = 'all' | 'ready' | 'draft' | 'publishing' | 'published' | 'failed'

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'ready', label: '待发' },
  { id: 'draft', label: '草稿' },
  { id: 'publishing', label: '发布中' },
  { id: 'published', label: '已发布' },
  { id: 'failed', label: '失败' },
]

const STATUS_LABEL: Record<ContentProject['status'], string> = {
  draft: '草稿',
  ready: '已定稿',
  queued: '排队中',
  publishing: '发布中',
  published: '已发布',
  partial: '部分成功',
  failed: '失败',
  reviewed: '已复盘',
}

const STATUS_CLS: Record<ContentProject['status'], string> = {
  draft: 'bg-muted text-muted-foreground',
  ready: 'bg-sky-50 text-sky-700',
  queued: 'bg-amber-50 text-amber-700',
  publishing: 'bg-amber-50 text-amber-700',
  published: 'bg-emerald-50 text-emerald-700',
  partial: 'bg-amber-50 text-amber-700',
  failed: 'bg-red-50 text-red-700',
  reviewed: 'bg-emerald-50 text-emerald-700',
}

interface Row {
  project: ContentProject
  latest?: PublishJob
  jobs: PublishJob[]
}

export function PublishPage() {
  const navigate = useNavigate()
  const { platforms, setNotice } = useConsoleStore()
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>('all')
  const [busyId, setBusyId] = useState('')

  const load = useCallback(async () => {
    const [projects, jobs] = await Promise.all([listProjects(), listJobs()])
    const byProject = new Map<string, PublishJob[]>()
    for (const job of jobs) {
      const list = byProject.get(job.projectId) || []
      list.push(job)
      byProject.set(job.projectId, list)
    }
    const next: Row[] = []
    for (const project of projects) {
      const jobList = (byProject.get(project.id) || []).sort(
        (a, b) => (b.finishedAt || b.startedAt || 0) - (a.finishedAt || a.startedAt || 0)
      )
      const hasJobs = jobList.length > 0
      const active = ['ready', 'queued', 'publishing', 'published', 'partial', 'failed', 'reviewed'].includes(project.status)
      if (!hasJobs && !active) continue
      next.push({ project, latest: jobList[0], jobs: jobList })
    }
    next.sort((a, b) => (b.latest?.finishedAt || b.project.updatedAt) - (a.latest?.finishedAt || a.project.updatedAt))
    setRows(next)
    setLoading(false)
  }, [])

  useEffect(() => {
    load().catch(() => setLoading(false))
  }, [load])

  const platformName = (id: string) => platforms.find(p => p.id === id)?.name || id

  const filtered = useMemo(() => {
    return rows.filter(row => {
      const status = row.project.status
      const latestFailed = row.latest?.status === 'failed'
      if (filter === 'all') return true
      if (filter === 'ready') return status === 'ready' || status === 'queued'
      if (filter === 'draft') return row.latest?.kind === 'draft' || status === 'draft'
      if (filter === 'publishing') return status === 'publishing' || status === 'queued'
      if (filter === 'published') return status === 'published' || status === 'reviewed'
      if (filter === 'failed') return status === 'failed' || status === 'partial' || latestFailed
      return true
    })
  }, [rows, filter])

  const counts = useMemo(() => {
    const failed = rows.filter(row => row.project.status === 'failed' || row.project.status === 'partial' || row.latest?.status === 'failed').length
    const draftOnly = rows.filter(row => row.latest?.kind === 'draft' && row.latest.results.some(r => r.success)).length
    return { failed, draftOnly }
  }, [rows])

  const publishDrafts = async (row: Row) => {
    const platformsToPublish = (row.latest?.results || [])
      .filter(result => result.success && result.draftOnly !== false)
      .map(result => result.platform)
    if (!platformsToPublish.length) {
      setNotice({ kind: 'info', text: '这次任务没有可继续发布的草稿，请打开内容工作台重新选择平台' })
      return
    }
    setBusyId(row.project.id)
    try {
      const result = await publishProject({
        project: row.project,
        platformIds: platformsToPublish,
        mode: 'publish',
        platforms: platforms.map(p => ({ id: p.id, name: p.name })),
      })
      const ok = result.results.filter(r => r.success).length
      const failed = result.results.length - ok
      setNotice({
        kind: ok ? 'ok' : 'error',
        text: ok ? `已提交发布：${ok} 个成功${failed ? `，${failed} 个失败` : ''}` : `发布失败：${result.error || '请打开内容工作台重试'}`,
      })
      await load()
    } catch (error) {
      setNotice({ kind: 'error', text: `发布失败：${(error as Error).message}` })
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="uga-eyebrow">发布</p>
          <h1 className="uga-page-title mt-1">草稿、发布队列与异常处理</h1>
          <p className="uga-page-desc">这里集中看每篇内容的平台发布结果：存草稿、立即发布、失败原因与重试入口。</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map(item => (
            <button
              key={item.id}
              onClick={() => setFilter(item.id)}
              className={filter === item.id ? 'uga-pill-active' : 'uga-pill'}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          {counts.failed > 0 && (
            <span className="flex items-center gap-1 text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5" /> {counts.failed} 个待处理
            </span>
          )}
          {counts.draftOnly > 0 && (
            <span className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" /> {counts.draftOnly} 篇草稿可继续发布
            </span>
          )}
          <button className="uga-btn-secondary px-2.5 py-1.5" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" /> 刷新
          </button>
          <button className="uga-btn-primary px-2.5 py-1.5" onClick={() => navigate('/workspace')}>
            <Send className="h-3.5 w-3.5" /> 去创作
          </button>
        </div>
      </div>

      {loading ? (
        <p className="py-16 text-center text-xs text-muted-foreground"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></p>
      ) : filtered.length === 0 ? (
        <div className="uga-empty py-12">
          还没有发布记录。到「创作」生成并打开一篇内容，点「发布」即可存草稿或一键发布。
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(({ project, latest }) => {
            const draftPlatforms = (latest?.results || []).filter(r => r.success && r.draftOnly !== false).map(r => r.platform)
            return (
              <div key={project.id} className="uga-card uga-card-hover space-y-2.5 p-4 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] ${STATUS_CLS[project.status]}`}>
                    {STATUS_LABEL[project.status]}
                  </span>
                  <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${project.type === 'imagetext' ? 'bg-rose-50 text-rose-700' : 'uga-badge-ocean'}`}>
                    {project.type === 'imagetext' ? '图文' : '文章'}
                  </span>
                  <button
                    className="min-w-0 flex-1 truncate text-left font-medium hover:text-primary"
                    onClick={() => navigate(`/project/${project.id}`)}
                    title={project.title}
                  >
                    {project.title || '未命名内容'}
                  </button>
                  <span className="text-[10.5px] text-muted-foreground">
                    {formatRelative(latest?.finishedAt || latest?.startedAt || project.updatedAt)}
                  </span>
                  {latest?.kind === 'draft' && draftPlatforms.length > 0 && (
                    <button
                      className="uga-btn-primary px-2.5 py-1 text-[11px]"
                      disabled={busyId === project.id}
                      onClick={() => void publishDrafts({ project, latest, jobs: [] })}
                      title="会重新填表并公开发布；不会删除平台里的旧草稿"
                    >
                      {busyId === project.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                      发布这 {draftPlatforms.length} 篇草稿
                    </button>
                  )}
                  {latest && latest.status === 'failed' && (
                    <button className="uga-btn-secondary px-2.5 py-1 text-[11px]" onClick={() => navigate(`/project/${project.id}`)}>
                      重试 / 排查
                    </button>
                  )}
                  <button className="uga-btn-ghost px-2 py-1 text-[11px]" onClick={() => navigate(`/project/${project.id}`)}>
                    查看时间线
                  </button>
                </div>

                {latest ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                    {latest.results.length === 0 ? (
                      <span className="text-muted-foreground">没有平台结果（消息可能未送达后台，请重试）</span>
                    ) : (
                      latest.results.map(result => (
                        <span key={result.platform} className="flex items-center gap-1">
                          {result.success ? (
                            result.draftOnly === false ? (
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Clock className="h-3 w-3 text-sky-600" />
                            )
                          ) : (
                            <XCircle className="h-3 w-3 text-red-600" />
                          )}
                          <span>{platformName(result.platform)}</span>
                          <span className="text-muted-foreground">
                            {result.success ? (result.draftOnly === false ? '已发布' : '草稿') : result.authExpired ? '需重新登录' : '失败'}
                          </span>
                          {result.success && result.postUrl && result.draftOnly === false && (
                            <button
                              className="text-primary hover:underline"
                              onClick={() => chrome.tabs.create({ url: result.postUrl! }).catch(() => {})}
                              title={result.postUrl}
                            >
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          )}
                        </span>
                      ))
                    )}
                    <span className="ml-auto text-[10px] text-muted-foreground">{formatDate(latest.finishedAt || latest.startedAt || Date.now())}</span>
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground">还没有发布任务</p>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
