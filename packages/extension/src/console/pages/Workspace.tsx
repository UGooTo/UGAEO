import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Flame, GalleryHorizontal, Gauge, Lightbulb, Loader2, PenLine, Sparkles, Trash2, X } from 'lucide-react'
import {
  ARTICLE_LENGTH_OPTIONS,
  WRITE_PLATFORMS,
  checkPotential,
  scoreAeo,
  HOT_PLATFORM_IDS,
  hotPlatformName,
  type ArticleLength,
  type ArticlePipelineResult,
  type ContentGoal,
  type ContentProject,
  type HotContext,
  type HotPlatformId,
  type ImageTextResult,
  type KnowledgeScope,
  type PotentialAction,
  type PotentialCheck,
  type PotentialHistoryItem,
  type ViralTemplate,
} from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { listProjects, newProject, removeProject, saveProject } from '../../lib/content/project-service'
import { listKnowledgeDocs } from '../../lib/db/knowledge'
import { listTopicIdeas, saveTopicIdea } from '../../lib/db/topic-ideas'
import { formatRelative } from '../lib/format'
import { attachRecentUsageToProject } from '../../lib/usage/ledger'
import { getAISettings, isAIReady } from '../../lib/ai-settings'
import { recordPreferenceSample } from '../../lib/rsi/preferences'
import { KnowledgeScopePicker, defaultKnowledgeScope } from '../components/KnowledgeScopePicker'
import { FindTopics, type FindTopicsUsePayload } from '../components/topics/FindTopics'
import { TemplatePicker } from '../components/TemplatePicker'
import { PotentialCheckCard } from '../components/PotentialCheckCard'
import { loadTemplateCatalog, type TemplateCatalog } from '../../lib/viral/templates'
import { loadPotentialHistory } from '../../lib/viral/history'

type Mode = 'article' | 'imagetext'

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

const GOALS: Array<{ value: ContentGoal | ''; label: string }> = [
  { value: '', label: '不指定目标' },
  { value: 'lead', label: '获客询盘' },
  { value: 'brand', label: '品牌认知' },
  { value: 'traffic', label: '流量阅读' },
  { value: 'trust', label: '建立信任' },
]

function parseHotParam(raw: string | null, title: string): HotContext | null {
  if (!raw) return null
  const [platform, rankText] = raw.split(':')
  if (!HOT_PLATFORM_IDS.includes(platform as HotPlatformId)) return null
  const rank = Number(rankText)
  return {
    platform: platform as HotPlatformId,
    rank: Number.isFinite(rank) && rank > 0 ? Math.round(rank) : 1,
    title,
    fetchedAt: Date.now(),
  }
}

export function WorkspacePage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const setNotice = useConsoleStore(s => s.setNotice)
  const tab: 'write' | 'topics' = searchParams.get('tab') === 'topics' ? 'topics' : 'write'

  // 总控台快捷入口可带 ?mode=imagetext / ?topic=热点标题 / ?hot=平台:排名 直接落到对应形态
  const [mode, setMode] = useState<Mode>(() => (searchParams.get('mode') === 'imagetext' ? 'imagetext' : 'article'))
  const [topic, setTopic] = useState(() => searchParams.get('topic') || '')
  const [hotContext, setHotContext] = useState<HotContext | null>(() =>
    parseHotParam(searchParams.get('hot'), searchParams.get('topic') || '')
  )
  const [activeTopicId, setActiveTopicId] = useState<string | null>(() => searchParams.get('topicId') || null)
  const [audience, setAudience] = useState('')
  const [goal, setGoal] = useState<ContentGoal | ''>('')
  const [platform, setPlatform] = useState('')
  const [length, setLength] = useState<ArticleLength>('medium')
  const [template, setTemplate] = useState<ViralTemplate | null>(null)
  const [templateCatalog, setTemplateCatalog] = useState<TemplateCatalog>({ builtin: [], mine: [], all: [], stats: {} })
  const [history, setHistory] = useState<PotentialHistoryItem[]>([])
  const [knowledgeScope, setKnowledgeScope] = useState<KnowledgeScope>(() => defaultKnowledgeScope())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [projects, setProjects] = useState<ContentProject[]>([])
  const [ready, setReady] = useState(false)

  const refresh = useCallback(async () => {
    setProjects(await listProjects())
    setReady(true)
  }, [])

  useEffect(() => {
    refresh().catch(() => setReady(true))
  }, [refresh])

  // v5.2：模板目录（含本账号实测）与历史表现（供潜力自检）
  useEffect(() => {
    let alive = true
    Promise.all([loadTemplateCatalog(), loadPotentialHistory()])
      .then(([catalog, items]) => {
        if (!alive) return
        setTemplateCatalog(catalog)
        setHistory(items)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const previewCheck = useMemo(() => {
    if (mode !== 'article' || !topic.trim()) return null
    return checkPotential({
      title: topic.trim(),
      platform: platform || undefined,
      hot: hotContext,
      templateId: template?.id,
      templateName: template?.name,
      history,
    })
  }, [mode, topic, platform, hotContext, template, history])

  const handlePotentialAction = (action: PotentialAction) => {
    if (action === 'add-hot') {
      setSearchParams({ tab: 'topics' }, { replace: true })
      return
    }
    if (action === 'switch-platform') {
      ;(document.getElementById('write-platform-select') as HTMLElement | null)?.focus()
      return
    }
    if (action === 'use-template') {
      document.getElementById('write-template-picker')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    ;(document.getElementById('write-topic-input') as HTMLElement | null)?.focus()
  }

  const goTab = (next: 'write' | 'topics') => {
    if (next === 'topics') setSearchParams({ tab: 'topics' }, { replace: true })
    else setSearchParams({}, { replace: true })
  }

  const applyUse = (payload: FindTopicsUsePayload) => {
    setTopic(payload.title)
    setHotContext(payload.hotContext || null)
    setActiveTopicId(payload.topicId || null)
    setError('')
    setSearchParams({}, { replace: true })
  }

  const generate = async () => {
    const text = topic.trim()
    if (!text || busy) return
    setBusy(true)
    setError('')
    const startedAt = Date.now()

    // 指定资料但一篇没选 = 不引用知识库
    const scopeForPayload: KnowledgeScope =
      knowledgeScope.mode === 'selected' && !(knowledgeScope.docIds?.length)
        ? { mode: 'none', includeProfile: false }
        : knowledgeScope
    const knowledgeField =
      scopeForPayload.mode === 'none'
        ? { useKnowledge: false }
        : { useKnowledge: true, knowledgeScope: scopeForPayload }

    const buildMeta = async (): Promise<Record<string, unknown>> => {
      const meta: Record<string, unknown> = { knowledgeScope: scopeForPayload }
      if (hotContext) meta.hotContext = hotContext
      if (platform) meta.platform = platform
      if (mode === 'article') {
        meta.length = length
        if (template) {
          meta.templateId = template.id
          meta.templateSnapshot = {
            id: template.id,
            name: template.name,
            kind: template.kind,
            formula: template.formula,
            ...(template.example ? { example: template.example } : {}),
            source: template.source,
          }
        }
      }
      if (scopeForPayload.mode === 'selected' && scopeForPayload.docIds?.length) {
        const docs = await listKnowledgeDocs().catch(() => [])
        meta.knowledgeScopeDocs = scopeForPayload.docIds!.map(id => ({
          id,
          title: docs.find(doc => doc.id === id)?.title || id,
        }))
      }
      return meta
    }

    const linkTopic = async (projectId: string, potential?: PotentialCheck) => {
      if (!activeTopicId) return
      try {
        const ideas = await listTopicIdeas()
        const current = ideas.find(item => item.id === activeTopicId)
        if (!current) return
        await saveTopicIdea({
          ...current,
          status: 'writing',
          projectId,
          ...(hotContext ? { hotContext } : {}),
          ...(potential
            ? { potential: { level: potential.level, score: potential.score, at: potential.checkedAt } }
            : {}),
          updatedAt: Date.now(),
        })
      } catch {
        // 选题关联失败不影响已生成的内容
      }
    }

    try {
      if (mode === 'article') {
        const response = await chrome.runtime.sendMessage({
          type: 'AI_TASK',
          payload: {
            type: 'illustrated',
            topic: text,
            audience: audience.trim() || undefined,
            length,
            ...(platform ? { platform } : {}),
            ...(template
              ? {
                  template: {
                    name: template.name,
                    kind: template.kind,
                    formula: template.formula,
                    ...(template.example ? { example: template.example } : {}),
                  },
                }
              : {}),
            ...(hotContext ? { hotContext } : {}),
            titles: true,
            ...knowledgeField,
          },
        })
        if (!response?.ok) throw new Error(response?.error || '生成失败')
        const result = response.data as ArticlePipelineResult
        const meta = await buildMeta()
        const project = await newProject({
          type: 'article',
          title: result.title || text,
          goal: goal || undefined,
          audience: audience.trim() || undefined,
          tags: result.tags,
          master: { markdown: result.markdown },
        })
        project.summary = result.summary
        project.knowledgeRefs = (response.meta?.knowledgeRefs || []) as ContentProject['knowledgeRefs']
        if (result.titles?.length) meta.candidateTitles = result.titles
        project.meta = { ...(project.meta || {}), ...meta }
        let saved = await saveProject(project)
        // 可选：生成后按规则建议自动修订一次（默认关闭，省算力）
        try {
          const settings = await getAISettings()
          if (settings.autoRevise && isAIReady(settings)) {
            const original = saved.master.markdown || ''
            const ruleScore = scoreAeo({ type: 'article', title: saved.title, summary: saved.summary, markdown: original })
            if (ruleScore.issues.length) {
              const reviseResponse = await chrome.runtime.sendMessage({
                type: 'AI_TASK',
                payload: {
                  type: 'revise',
                  projectId: saved.id,
                  title: saved.title,
                  content: original,
                  issues: ruleScore.issues.map(issue => ({ message: issue.message, dim: issue.dim })),
                },
              })
              const revised = reviseResponse?.ok ? String(reviseResponse.data || '').trim() : ''
              if (revised) {
                saved = await saveProject({ ...saved, master: { ...saved.master, markdown: revised } })
                await recordPreferenceSample({
                  taskType: 'revise',
                  projectId: saved.id,
                  original,
                  final: revised,
                  accepted: true,
                }).catch(() => undefined)
                setNotice({ kind: 'info', text: '已按规则建议自动修订 1 轮（可在工作台继续微调）' })
              }
            }
          }
        } catch {
          // 自动修订失败不影响已生成的内容
        }
        // v5.2：按最终内容做一次潜力自检并写入 meta（发布回填后用于校准）；失败不影响已生成的内容
        let potentialCheck: PotentialCheck | undefined
        try {
          potentialCheck = checkPotential({
            title: saved.title,
            platform: platform || undefined,
            hot: hotContext,
            templateId: template?.id,
            templateName: template?.name,
            markdown: saved.master.markdown,
            tags: saved.tags,
            history,
          })
          saved = await saveProject({ ...saved, meta: { ...(saved.meta || {}), potentialCheck } })
        } catch {
          // 自检失败不阻塞进入工作台
        }
        await linkTopic(saved.id, potentialCheck)
        await attachRecentUsageToProject(saved.id, startedAt).catch(() => 0)
        navigate(`/project/${saved.id}`)
      } else {
        const response = await chrome.runtime.sendMessage({
          type: 'AI_TASK',
          payload: {
            type: 'imagetext',
            topic: text,
            pages: 5,
            style: '清爽白底',
            audience: audience.trim() || undefined,
            ...knowledgeField,
          },
        })
        if (!response?.ok) throw new Error(response?.error || '生成失败')
        const result = response.data as ImageTextResult
        const pages = result.pages.map((p, i) => ({ ...p, id: p.id || `p${i + 1}` }))
        const meta = await buildMeta()
        const project = await newProject({
          type: 'imagetext',
          title: result.title || text,
          goal: goal || undefined,
          audience: audience.trim() || undefined,
          tags: result.tags,
          master: {
            imageText: {
              title: result.title,
              caption: result.caption,
              tags: result.tags,
              pages,
              style: '清爽白底',
              coverPrompt: result.coverPrompt,
              updatedAt: Date.now(),
            },
          },
        })
        project.knowledgeRefs = (response.meta?.knowledgeRefs || []) as ContentProject['knowledgeRefs']
        project.meta = { ...(project.meta || {}), ...meta }
        await saveProject(project)
        await linkTopic(project.id)
        await attachRecentUsageToProject(project.id, startedAt).catch(() => 0)
        navigate(`/project/${project.id}`)
      }
    } catch (err) {
      setError((err as Error).message)
      setNotice({ kind: 'error', text: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const remove = async (project: ContentProject) => {
    if (!window.confirm(`删除内容「${project.title || '未命名'}」？`)) return
    await removeProject(project.id)
    await refresh()
  }

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-4">
      {/* 顶部 Tab：写作 / 找选题 */}
      <div className="flex w-fit items-center gap-1 rounded-lg border bg-muted/30 p-1 text-xs">
        <button
          onClick={() => goTab('write')}
          className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 ${
            tab === 'write' ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <PenLine className="h-3.5 w-3.5" />
          写作
        </button>
        <button
          onClick={() => goTab('topics')}
          className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 ${
            tab === 'topics' ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Lightbulb className="h-3.5 w-3.5" />
          找选题
        </button>
      </div>

      {tab === 'topics' ? (
        <FindTopics onUse={applyUse} />
      ) : (
        <div className="space-y-5">
          <section className="uga-card p-5">
            <div className="mb-3 flex flex-wrap gap-2">
              {([
                { id: 'article' as const, label: '爆款文章', desc: '公众号 / 知乎 / 头条', icon: PenLine },
                { id: 'imagetext' as const, label: '爆款图文', desc: '小红书 / 抖音图文', icon: GalleryHorizontal },
              ]).map(item => {
                const active = mode === item.id
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    onClick={() => setMode(item.id)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                      active ? 'border-emerald-600 bg-emerald-600 text-white' : 'bg-background hover:bg-muted/50'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>
                      <span className="block font-medium">{item.label}</span>
                      <span className={`block text-[10px] ${active ? 'text-white/75' : 'text-muted-foreground'}`}>{item.desc}</span>
                    </span>
                  </button>
                )
              })}
            </div>

            {hotContext && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[11px] text-orange-700">
                <Flame className="h-3.5 w-3.5 flex-shrink-0" />
                <span className="min-w-0 flex-1 truncate">
                  来自 {hotPlatformName(hotContext.platform)} 热点 第 {hotContext.rank} 位：{hotContext.title}
                </span>
                <button
                  onClick={() => {
                    setHotContext(null)
                  }}
                  title="移除热点上下文"
                  className="flex-shrink-0 hover:text-orange-900"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className={`grid gap-4 ${mode === 'article' ? 'lg:grid-cols-[minmax(0,1fr)_300px]' : ''}`}>
              <div className="min-w-0">
                <textarea
                  id="write-topic-input"
                  className="uga-input min-h-28 text-sm"
                  placeholder="今天想写什么？可以是一个主题、一个客户常问的问题，或粘贴参考链接"
                  value={topic}
                  onChange={e => setTopic(e.target.value)}
                />

                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <input
                    className="uga-input w-40 text-xs"
                    placeholder="目标读者（可选）"
                    value={audience}
                    onChange={e => setAudience(e.target.value)}
                  />
                  <select className="uga-input w-32 text-xs" value={goal} onChange={e => setGoal(e.target.value as ContentGoal | '')}>
                    {GOALS.map(g => (
                      <option key={g.value} value={g.value}>{g.label}</option>
                    ))}
                  </select>
                  <select
                    id="write-platform-select"
                    className="uga-input w-36 text-xs"
                    value={platform}
                    onChange={e => setPlatform(e.target.value)}
                    title="目标平台（会影响标题长度与语气）"
                  >
                    <option value="">目标平台（可选）</option>
                    {WRITE_PLATFORMS.map(item => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                  {mode === 'article' && (
                    <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      篇幅
                      <select
                        className="uga-input w-32 text-xs"
                        value={length}
                        onChange={e => setLength(e.target.value as ArticleLength)}
                      >
                        {ARTICLE_LENGTH_OPTIONS.map(option => (
                          <option key={option.id} value={option.id}>
                            {option.label}（{option.range[0]}–{option.range[1]}）
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {mode === 'article' && (
                  <div className="mt-3" id="write-template-picker">
                    <TemplatePicker
                      templates={templateCatalog.all}
                      stats={templateCatalog.stats}
                      value={template?.id || ''}
                      onChange={setTemplate}
                      disabled={busy}
                    />
                  </div>
                )}

                <div className="mt-3">
                  <KnowledgeScopePicker value={knowledgeScope} onChange={setKnowledgeScope} disabled={busy} />
                </div>

                {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-muted-foreground">
                    生成只引用你选择的知识库资料（最相关的 3–6 段）；没有资料也能直接写。保存后自动进入知识库的「生成内容资产」。
                  </p>
                  <button
                    className="uga-btn-primary ml-auto px-4 py-2 text-xs"
                    disabled={busy || !topic.trim()}
                    onClick={() => void generate()}
                  >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    {busy ? '生成中…' : mode === 'article' ? '生成爆款文章' : '生成爆款图文'}
                  </button>
                </div>
              </div>

              {mode === 'article' && (
                <div className="min-w-0 space-y-2">
                  {previewCheck ? (
                    <>
                      <PotentialCheckCard check={previewCheck} onAction={handlePotentialAction} />
                      <p className="px-1 text-[10px] leading-relaxed text-muted-foreground">
                        生成前按主题、标题、模板与热点估分；成稿后会在工作台按正文重新体检。
                      </p>
                    </>
                  ) : (
                    <div className="uga-card flex h-full min-h-36 flex-col items-center justify-center gap-1.5 p-4 text-center text-[11px] leading-relaxed text-muted-foreground">
                      <Gauge className="h-4 w-4 text-muted-foreground/70" />
                      <p>输入主题后，这里显示发布前体检：标题力 / 平台契合 / 内容结构 / 热点势能。</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-medium">最近内容</h2>
              <span className="text-[11px] text-muted-foreground">共 {projects.length} 篇</span>
            </div>
            {!ready ? (
              <p className="py-8 text-center text-xs text-muted-foreground"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></p>
            ) : projects.length === 0 ? (
              <div className="uga-card p-8 text-center text-xs text-muted-foreground">
                还没有内容。上面输入一个主题开始你的第一条内容。
              </div>
            ) : (
              <div className="space-y-2">
                {projects.slice(0, 30).map(project => (
                  <div key={project.id} className="uga-card flex items-center gap-3 p-3 text-xs">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] ${project.type === 'imagetext' ? 'bg-rose-50 text-rose-700' : 'bg-sky-50 text-sky-700'}`}>
                      {project.type === 'imagetext' ? '图文' : '文章'}
                    </span>
                    <button
                      className="min-w-0 flex-1 truncate text-left font-medium hover:text-primary"
                      onClick={() => navigate(`/project/${project.id}`)}
                    >
                      {project.title || '未命名内容'}
                    </button>
                    <span className="text-muted-foreground">{STATUS_LABEL[project.status] || project.status}</span>
                    <span className="text-muted-foreground">{formatRelative(project.updatedAt)}</span>
                    <button className="text-primary hover:underline" onClick={() => navigate(`/project/${project.id}`)}>
                      打开 <ArrowRight className="inline h-3 w-3" />
                    </button>
                    <button className="text-muted-foreground hover:text-red-600" onClick={() => void remove(project)} title="删除">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
