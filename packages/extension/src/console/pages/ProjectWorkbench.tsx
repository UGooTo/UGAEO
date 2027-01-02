import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, CopyCheck, History, Loader2, Send, Sparkles, XCircle } from 'lucide-react'
import {
  buildImagePackZip,
  checkPotential,
  mergeAeoJudgement,
  scoreAeo,
  type AeoJudgeResult,
  type AeoScore,
  type AeoSimulateResult,
  type ContentProject,
  type HotContext,
  type MetricSnapshotRecord,
  type PotentialAction,
  type PotentialCheck,
  type PotentialHistoryItem,
  type PublishJob,
} from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { getProject, nextVersion, saveProject } from '../../lib/content/project-service'
import { publishProject } from '../../lib/content/publish-service'
import { renderImageTextCards } from '../lib/card-render'
import { getBrandProfile } from '../../lib/db/knowledge'
import { listJobsByProject } from '../../lib/db/jobs'
import { listSnapshotsByProject, saveSnapshot } from '../../lib/db/metrics'
import { getAISettings, isAIReady } from '../../lib/ai-settings'
import { formatRelative } from '../lib/format'
import { PublishPreflightDrawer } from '../components/PublishPreflightDrawer'
import { PotentialCheckCard } from '../components/PotentialCheckCard'
import { TitleCandidates } from '../components/article/TitleCandidates'
import { ArticleStudio } from '../components/article/ArticleStudio'
import { ImageTextStudio } from '../components/imagetext/ImageTextStudio'
import { loadPotentialHistory } from '../../lib/viral/history'
import { UsageMeter } from '../components/UsageMeter'
import { downloadBytes } from '../../lib/package/io'
import { recordPreferenceSample } from '../../lib/rsi/preferences'
import {
  getPlatformPrefs,
  listPresets,
  resolvePresetPlatforms,
  type PlatformPreset,
} from '../../lib/db/presets'
import { usePersistentState } from '../lib/drafts'
import { writeOperationDraft } from '../../lib/operation-drafts'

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

const SOURCE_LABEL: Record<string, string> = { api: '自动', page: '页面', manual: '手填' }

const METRIC_FIELDS = ['views', 'likes', 'comments', 'collects', 'shares'] as const
const METRIC_LABEL: Record<(typeof METRIC_FIELDS)[number], string> = {
  views: '阅读',
  likes: '点赞',
  comments: '评论',
  collects: '收藏',
  shares: '转发',
}

export function ProjectWorkbench() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const setNotice = useConsoleStore(s => s.setNotice)
  const platforms = useConsoleStore(s => s.platforms)
  const [project, setProject] = useState<ContentProject | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [renderingCards, setRenderingCards] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [presets, setPresets] = useState<PlatformPreset[]>([])
  const [selectedPlatformIds, setSelectedPlatformIds] = useState<string[]>([])
  const [aiReady, setAiReady] = useState(false)
  const [jobs, setJobs] = useState<PublishJob[]>([])
  const [snapshots, setSnapshots] = useState<MetricSnapshotRecord[]>([])
  const [brandName, setBrandName] = useState('')
  const [aeoBusy, setAeoBusy] = useState<'judge' | 'simulate' | 'fix' | null>(null)
  const [history, setHistory] = useState<PotentialHistoryItem[]>([])
  const [autoSavedAt, setAutoSavedAt] = useState(0)

  // 工作台里的 AI 评审 / 预演结果（花过算力的）与效果回填草稿：切页、刷新都保留
  const aeoDraftKey = `workbench:${id}:aeo`
  const [aeoResults, setAeoResults] = usePersistentState<{
    aiJudgement: AeoJudgeResult | null
    simulate: AeoSimulateResult | null
  }>(aeoDraftKey, { aiJudgement: null, simulate: null }, { label: '工作台 · AI 评审与预演结果' })
  const aiJudgement = aeoResults.aiJudgement
  const simulate = aeoResults.simulate
  const aeoResultsRef = useRef(aeoResults)
  aeoResultsRef.current = aeoResults
  const setAiJudgement = (value: AeoJudgeResult | null) => {
    const next = { ...aeoResultsRef.current, aiJudgement: value }
    aeoResultsRef.current = next
    setAeoResults(next)
    void writeOperationDraft(aeoDraftKey, next, '工作台 · AI 评审与预演结果')
  }
  const setSimulate = (value: AeoSimulateResult | null) => {
    const next = { ...aeoResultsRef.current, simulate: value }
    aeoResultsRef.current = next
    setAeoResults(next)
    void writeOperationDraft(aeoDraftKey, next, '工作台 · AI 评审与预演结果')
  }

  const [backfillDraft, setBackfillDraft] = usePersistentState<{
    platform: string
    values: Record<string, string>
  }>(`workbench:${id}:backfill`, { platform: '', values: {} }, { label: '工作台 · 效果回填草稿' })
  const backfillPlatform = backfillDraft.platform
  const backfillValues = backfillDraft.values
  const setBackfillPlatform = (updater: string | ((prev: string) => string)) =>
    setBackfillDraft(prev => ({
      ...prev,
      platform: typeof updater === 'function' ? updater(prev.platform) : updater,
    }))
  const setBackfillValues = (
    updater: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)
  ) =>
    setBackfillDraft(prev => ({
      ...prev,
      values: typeof updater === 'function' ? updater(prev.values) : updater,
    }))

  // ── 编辑自动暂存：输入停下来 0.6s 就写库，切页 / 关闭前也立即落盘，不再依赖点「保存」 ──
  const projectRef = useRef<ContentProject | null>(null)
  projectRef.current = project
  const lastSavedSigRef = useRef('')
  const dirtyRef = useRef(false)
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve())

  const enqueueSave = useCallback((next: ContentProject): Promise<ContentProject> => {
    const task = saveQueueRef.current.catch(() => undefined).then(() => saveProject(next))
    saveQueueRef.current = task.catch(() => undefined)
    return task as Promise<ContentProject>
  }, [])

  const flushAutoSave = useCallback(() => {
    if (!dirtyRef.current || !projectRef.current) return
    const current = projectRef.current
    dirtyRef.current = false
    const sig = JSON.stringify(current)
    void enqueueSave(current)
      .then(saved => {
        if (JSON.stringify(projectRef.current) === sig) {
          lastSavedSigRef.current = JSON.stringify(saved)
        }
      })
      .catch(() => undefined)
  }, [enqueueSave])

  const refreshHistory = useCallback(async (projectId: string) => {
    const [jobList, snapList] = await Promise.all([
      listJobsByProject(projectId).catch(() => [] as PublishJob[]),
      listSnapshotsByProject(projectId).catch(() => [] as MetricSnapshotRecord[]),
    ])
    setJobs(jobList)
    setSnapshots(snapList)
    setBackfillPlatform(prev => prev || jobList.flatMap(j => j.results || []).map(r => r.platform).find(Boolean) || '')
  }, [])

  useEffect(() => {
    let alive = true
    // 切到另一篇内容前，先把手头这篇没保存的编辑落盘
    if (dirtyRef.current && projectRef.current) flushAutoSave()
    getProject(id)
      .then(async p => {
        if (alive && p) {
          lastSavedSigRef.current = JSON.stringify(p)
          projectRef.current = p
          dirtyRef.current = false
        }
        if (alive) setProject(p)
        if (!p) return
        const [presetList, prefs, brand] = await Promise.all([listPresets(), getPlatformPrefs(), getBrandProfile().catch(() => null)])
        if (brand?.brandName) setBrandName(brand.brandName)
        if (!alive) return
        setPresets(presetList)
        const authed = useConsoleStore.getState().platforms.filter(x => x.isAuthenticated).map(x => x.id)
        const resolved = resolvePresetPlatforms(presetList, prefs, authed, p.type)
        setSelectedPlatformIds(resolved.platformIds)
        await refreshHistory(p.id)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    getAISettings()
      .then(settings => {
        if (alive) setAiReady(settings.enabled && isAIReady(settings))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [id, refreshHistory, flushAutoSave])

  // 防抖自动暂存：任何字段改动（标题 / 摘要 / 标签 / 正文 / 图文卡片 / 配图 / 自检）都会写库
  useEffect(() => {
    if (!project || loading) return
    const sig = JSON.stringify(project)
    if (sig === lastSavedSigRef.current) return
    dirtyRef.current = true
    const snapshot = project
    const timer = setTimeout(async () => {
      if (!projectRef.current || JSON.stringify(projectRef.current) !== sig) return
      try {
        const saved = await enqueueSave(snapshot)
        if (projectRef.current && JSON.stringify(projectRef.current) === sig) {
          lastSavedSigRef.current = JSON.stringify(saved)
          dirtyRef.current = false
          if (JSON.stringify(projectRef.current) !== JSON.stringify(saved)) setProject(saved)
        } else {
          // 保存期间又有新输入：记下已落盘的版本，下一轮继续存
          lastSavedSigRef.current = JSON.stringify(saved)
          dirtyRef.current = true
        }
        setAutoSavedAt(Date.now())
      } catch {
        // 自动暂存失败不打断编辑；点「保存」可手动重试
      }
    }, 600)
    return () => clearTimeout(timer)
  }, [project, loading, enqueueSave])

  // 离开页面 / 关闭标签页前把待写改动立即落盘
  useEffect(() => {
    window.addEventListener('pagehide', flushAutoSave)
    return () => {
      window.removeEventListener('pagehide', flushAutoSave)
      flushAutoSave()
    }
  }, [flushAutoSave])

  // v5.2：账号历史（潜力自检的「历史」维度）
  useEffect(() => {
    let alive = true
    loadPotentialHistory()
      .then(items => {
        if (alive) setHistory(items)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const ruleAeo = useMemo(() => {
    if (!project) return null
    return scoreAeo({
      type: project.type,
      title: project.title,
      summary: project.summary,
      markdown: project.master.markdown,
      imageText: project.master.imageText,
    })
  }, [project])
  const aeo = useMemo<AeoScore | null>(() => (ruleAeo ? mergeAeoJudgement(ruleAeo, aiJudgement) : null), [ruleAeo, aiJudgement])

  // v5.2：文章实时潜力自检（纯本地，随标题 / 正文 / 模板变化实时更新）
  const potential = useMemo<PotentialCheck | null>(() => {
    if (!project || project.type !== 'article') return null
    const meta = (project.meta || {}) as Record<string, unknown>
    const snapshot = meta.templateSnapshot as { name?: string } | undefined
    return checkPotential({
      title: project.title,
      platform: typeof meta.platform === 'string' ? meta.platform : undefined,
      hot: (meta.hotContext as HotContext | undefined) || undefined,
      templateId: typeof meta.templateId === 'string' ? meta.templateId : undefined,
      templateName: snapshot?.name,
      markdown: project.master.markdown,
      tags: project.tags,
      history,
    })
  }, [project, history])

  if (loading) {
    return <p className="py-16 text-center text-xs text-muted-foreground"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></p>
  }
  if (!project) {
    return (
      <div className="py-16 text-center text-sm text-muted-foreground">
        内容不存在或已删除。
        <button className="ml-2 text-primary hover:underline" onClick={() => navigate('/workspace')}>返回创作</button>
      </div>
    )
  }

  const patch = (next: Partial<ContentProject>) => setProject({ ...project, ...next })
  const patchImageText = (patchDraft: Partial<NonNullable<ContentProject['master']['imageText']>>) => {
    if (!project.master.imageText) return
    setProject({ ...project, master: { ...project.master, imageText: { ...project.master.imageText, ...patchDraft, updatedAt: Date.now() } } })
  }

  const acceptSaved = (saved: ContentProject) => {
    lastSavedSigRef.current = JSON.stringify(saved)
    projectRef.current = saved
    dirtyRef.current = false
    setProject(saved)
  }

  const save = async (): Promise<ContentProject | null> => {
    setSaving(true)
    try {
      const saved = await enqueueSave(project)
      acceptSaved(saved)
      return saved
    } catch (error) {
      setNotice({ kind: 'error', text: `保存失败：${(error as Error).message}` })
      return null
    } finally {
      setSaving(false)
    }
  }

  const savePotential = async () => {
    if (!potential) return
    setSaving(true)
    try {
      const saved = await enqueueSave({
        ...project,
        meta: { ...(project.meta || {}), potentialCheck: potential },
      })
      acceptSaved(saved)
      setNotice({ kind: 'ok', text: `已保存本次潜力自检（${potential.score} 分），发布回填后用于校准` })
    } catch (error) {
      setNotice({ kind: 'error', text: `保存自检失败：${(error as Error).message}` })
    } finally {
      setSaving(false)
    }
  }

  const handlePotentialAction = (action: PotentialAction) => {
    if (action === 'rewrite-title') {
      const input = document.getElementById('project-title-input') as HTMLInputElement | null
      input?.focus()
      input?.select()
      return
    }
    const hint: Partial<Record<PotentialAction, string>> = {
      'switch-platform': '目标平台在右侧「发布平台组」里切换，再发布',
      'use-template': '模板在创作页套用；可以先「基于此出新版」再回到创作页重新生成',
      'add-hot': '去「创作 → 找选题」看六平台热点，再把合适的热点带入新选题',
    }
    if (hint[action]) setNotice({ kind: 'info', text: hint[action] })
  }

  const persistProject = async (next: ContentProject): Promise<ContentProject | null> => {
    setSaving(true)
    try {
      const saved = await enqueueSave(next)
      acceptSaved(saved)
      return saved
    } catch (error) {
      setNotice({ kind: 'error', text: `保存失败：${(error as Error).message}` })
      return null
    } finally {
      setSaving(false)
    }
  }

  const renderCards = async (): Promise<ContentProject | null> => {
    const draft = project.master.imageText
    if (!draft) return project
    setRenderingCards(true)
    try {
      const brand = await getBrandProfile().catch(() => null)
      const { draft: rendered, rendered: count } = await renderImageTextCards(draft, brand?.brandName || '')
      const next = await enqueueSave({ ...project, master: { ...project.master, imageText: rendered } })
      acceptSaved(next)
      setNotice({ kind: 'ok', text: count ? `已合成 ${count} 张卡片图` : '卡片图已是最新' })
      return next
    } catch (error) {
      setNotice({ kind: 'error', text: `卡片图合成失败：${(error as Error).message}` })
      return null
    } finally {
      setRenderingCards(false)
    }
  }

  const runPublish = async (mode: 'draft' | 'publish', platformIds: string[]) => {
    let saved = await save()
    if (!saved) return
    if (saved.type === 'imagetext') {
      const rendered = await renderCards()
      if (!rendered) return
      saved = rendered
      const images = (saved.master.imageText?.pages || []).map(p => p.cardImage || p.image).filter(Boolean)
      if (!images.length) {
        setNotice({ kind: 'error', text: '卡片图合成失败：请检查浏览器是否允许 Canvas，或重新生成后再试' })
        return
      }
    }
    setPublishing(true)
    try {
      const result = await publishProject({
        project: saved,
        platformIds,
        mode,
        platforms: platforms.map(p => ({ id: p.id, name: p.name })),
      })
      acceptSaved(result.project)
      await refreshHistory(result.project.id)
      setDrawerOpen(false)

      if (result.error && !result.results.length) {
        setNotice({ kind: 'error', text: `发布失败：${result.error}` })
      } else {
        const okCount = result.results.filter(r => r.success).length
        const failCount = result.results.length - okCount
        const draftOnly = result.results.filter(r => r.success && r.draftOnly !== false).length
        const text =
          mode === 'draft'
            ? `已存为草稿：${okCount} 个平台${failCount ? `，${failCount} 个失败` : ''}`
            : `发布完成：${okCount} 个平台${draftOnly ? `（其中 ${draftOnly} 个仅存草稿）` : ''}${failCount ? `，${failCount} 个失败` : ''}`
        setNotice({ kind: failCount && !okCount ? 'error' : 'ok', text })
      }
    } catch (error) {
      setNotice({ kind: 'error', text: `发布失败：${(error as Error).message}` })
    } finally {
      setPublishing(false)
    }
  }

  const exportPack = async () => {
    if (project.type !== 'imagetext' || renderingCards) return
    let current = project
    const draft = current.master.imageText
    if (!draft) return
    const collectImages = () =>
      (current.master.imageText?.pages || [])
        .map(page => page.cardImage || page.image)
        .filter((src): src is string => !!src && src.startsWith('data:'))
    let images = collectImages()
    if (images.length === 0) {
      const rendered = await renderCards()
      if (!rendered) return
      current = rendered
      images = collectImages()
    }
    try {
      const bytes = await buildImagePackZip({
        title: current.title || draft.title,
        caption: draft.caption || '',
        tags: draft.tags,
        images,
      })
      const safeName = (current.title || '图文').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)
      downloadBytes(bytes, `${safeName}-图文卡片.zip`)
      setNotice({ kind: 'ok', text: `已导出图片包（${images.length} 张卡片图 + caption.txt）` })
    } catch (error) {
      setNotice({ kind: 'error', text: `导出图片包失败：${(error as Error).message}` })
    }
  }

  const makeNext = async () => {
    const saved = await save()
    if (!saved) return
    const next = await nextVersion(saved)
    setNotice({ kind: 'ok', text: `已创建第 ${next.version} 版，可修改后重新发布` })
    navigate(`/project/${next.id}`)
  }

  const aeoBody = (): string => {
    if (project.type === 'imagetext' && project.master.imageText) {
      const draft = project.master.imageText
      return [draft.title, draft.caption, ...draft.pages.map((page, index) => `第${index + 1}页：${page.heading}｜${page.body}`)].join('\n')
    }
    return project.master.markdown || ''
  }

  const runJudge = async () => {
    if (aeoBusy) return
    setAeoBusy('judge')
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: {
          type: 'judge',
          projectId: project.id,
          contentType: project.type,
          title: project.title,
          summary: project.summary,
          body: aeoBody(),
          brandName: brandName || undefined,
          ruleScore: ruleAeo || undefined,
        },
      })
      if (!response?.ok) throw new Error(response?.error || 'AI 评审失败')
      setAiJudgement(response.data as AeoJudgeResult)
      setNotice({ kind: 'ok', text: 'AI 评审完成：分数与问题已合并显示' })
    } catch (error) {
      setNotice({ kind: 'error', text: `AI 评审失败：${(error as Error).message}` })
    } finally {
      setAeoBusy(null)
    }
  }

  const runSimulate = async () => {
    if (aeoBusy) return
    setAeoBusy('simulate')
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: {
          type: 'aeoSimulate',
          projectId: project.id,
          contentType: project.type,
          title: project.title,
          summary: project.summary,
          body: aeoBody(),
          brandName: brandName || undefined,
        },
      })
      if (!response?.ok) throw new Error(response?.error || 'AI 预演失败')
      setSimulate(response.data as AeoSimulateResult)
    } catch (error) {
      setNotice({ kind: 'error', text: `AI 预演失败：${(error as Error).message}` })
    } finally {
      setAeoBusy(null)
    }
  }

  const fixIssue = async (issue: AeoScore['issues'][number]) => {
    if (aeoBusy) return
    if (project.type === 'imagetext') {
      setNotice({ kind: 'info', text: '图文卡片暂不支持自动修订，请按建议手动调整卡片文字' })
      return
    }
    setAeoBusy('fix')
    try {
      const markdown = project.master.markdown || ''
      if (issue.fix === 'add_summary' || issue.id === 'summary') {
        const response = await chrome.runtime.sendMessage({
          type: 'AI_TASK',
          payload: { type: 'summary', content: markdown.slice(0, 6000), maxLength: 140, projectId: project.id },
        })
        if (!response?.ok) throw new Error(response?.error || '生成摘要失败')
        const summary = String(response.data || '').trim()
        if (!summary) throw new Error('AI 没有返回摘要')
        await recordPreferenceSample({
          taskType: 'summary',
          projectId: project.id,
          original: project.summary || '',
          final: summary,
          accepted: true,
        }).catch(() => undefined)
        const next = { ...project, summary }
        const saved = await enqueueSave(next)
        acceptSaved(saved)
        setAiJudgement(null)
        setSimulate(null)
        setNotice({ kind: 'ok', text: '已补充摘要' })
        return
      }
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: {
          type: 'revise',
          projectId: project.id,
          title: project.title,
          content: markdown,
          issues: [{ message: issue.message, dim: issue.dim }],
        },
      })
      if (!response?.ok) throw new Error(response?.error || 'AI 修订失败')
      const revised = String(response.data || '').trim()
      if (!revised) throw new Error('AI 没有返回修订结果')
      await recordPreferenceSample({
        taskType: 'revise',
        projectId: project.id,
        original: markdown,
        final: revised,
        accepted: true,
      }).catch(() => undefined)
      const saved = await enqueueSave({ ...project, master: { ...project.master, markdown: revised } })
      acceptSaved(saved)
      setAiJudgement(null)
      setSimulate(null)
      setNotice({ kind: 'ok', text: '已按建议修订正文（可继续手动微调）' })
    } catch (error) {
      setNotice({ kind: 'error', text: `AI 修复失败：${(error as Error).message}` })
    } finally {
      setAeoBusy(null)
    }
  }

  const submitBackfill = async () => {
    const platform = backfillPlatform.trim()
    if (!platform) {
      setNotice({ kind: 'error', text: '先选择一个平台' })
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
      setNotice({ kind: 'error', text: '至少填写一个数字（如阅读数）' })
      return
    }
    const now = Date.now()
    await saveSnapshot({
      id: `snap-manual-${project.id}-${platform}-${now}`,
      projectId: project.id,
      platform,
      at: now,
      source: 'manual',
      ...metrics,
    })
    setBackfillValues({})
    await refreshHistory(project.id)
    setNotice({ kind: 'ok', text: `已回填 ${platform} 的数据` })
  }

  const platformOptions = Array.from(
    new Set([
      ...jobs.flatMap(j => j.results || []).map(r => r.platform),
      ...snapshots.map(s => s.platform),
      ...selectedPlatformIds,
    ])
  )

  // v5.1：用户选了「指定资料」，但这些文档没被检索命中时明确提示，避免「选了却没用上」
  const scopeDocList = Array.isArray((project.meta as { knowledgeScopeDocs?: unknown } | undefined)?.knowledgeScopeDocs)
    ? ((project.meta as { knowledgeScopeDocs?: Array<{ id: string; title: string }> }).knowledgeScopeDocs || [])
    : []
  const usedDocIds = new Set(project.knowledgeRefs.map(ref => ref.docId))
  const missedScopeDocs = scopeDocList.filter(doc => doc.id && !usedDocIds.has(doc.id))

  // v5.2：AI 标题候选与套用的模板（都来自生成时写入的 meta）
  const metaRecord = (project.meta || {}) as Record<string, unknown>
  const candidateTitles = Array.isArray(metaRecord.candidateTitles)
    ? (metaRecord.candidateTitles as unknown[]).filter(
        (item): item is string => typeof item === 'string' && item.trim().length > 0
      )
    : []
  const appliedTemplateName =
    typeof (metaRecord.templateSnapshot as { name?: unknown } | undefined)?.name === 'string'
      ? String((metaRecord.templateSnapshot as { name?: unknown }).name)
      : ''

  return (
    <div className="mx-auto w-full max-w-[1360px] space-y-4">
      <div className="uga-card sticky top-0 z-10 flex flex-wrap items-center gap-2 px-4 py-3 text-xs">
        <button className="uga-btn-ghost px-2 py-1" onClick={() => navigate('/workspace')}>
          <ArrowLeft className="h-3.5 w-3.5" /> 返回创作
        </button>
        <span className="text-muted-foreground">/</span>
        <span className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${project.type === 'imagetext' ? 'bg-rose-50 text-rose-700' : 'uga-badge-ocean'}`}>
          {project.type === 'imagetext' ? '爆款图文' : '爆款文章'}
        </span>
        <span className="rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">{STATUS_LABEL[project.status]}</span>
        <span className="text-[10.5px] text-muted-foreground">v{project.version}</span>
        {project.parentId && <span className="text-[10.5px] text-muted-foreground">迭代自上一版</span>}
        <div className="ml-auto flex items-center gap-2">
          {autoSavedAt > 0 && (
            <span className="hidden text-[10.5px] text-muted-foreground sm:inline" title="编辑会自动暂存，刷新或切页都不会丢">
              已自动暂存 {formatRelative(autoSavedAt)}
            </span>
          )}
          <button className="uga-btn-secondary px-3 py-1.5" onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CopyCheck className="h-3.5 w-3.5" />}
            保存
          </button>
          <button className="uga-btn-ghost px-3 py-1.5" onClick={() => void makeNext()}>
            基于此出新版
          </button>
          <button id="workbench-publish-btn" className="uga-btn-primary px-3.5 py-1.5" onClick={() => setDrawerOpen(true)} disabled={publishing || renderingCards}>
            {publishing || renderingCards ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            发布
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <section className="uga-card space-y-3 p-5 sm:p-6">
            <input
              id="project-title-input"
              className="uga-input text-base font-semibold"
              value={project.title}
              placeholder="标题"
              onChange={e => patch({ title: e.target.value })}
            />
            {appliedTemplateName && (
              <p className="text-[10.5px] text-muted-foreground">套用模板：{appliedTemplateName}</p>
            )}
            {project.type === 'article' && candidateTitles.length > 0 && (
              <TitleCandidates titles={candidateTitles} current={project.title} onPick={title => patch({ title })} />
            )}
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_200px]">
              <input
                className="uga-input text-xs"
                value={project.summary || ''}
                placeholder="摘要 / 导语（60~120 字，AI 搜索可直接摘录）"
                onChange={e => patch({ summary: e.target.value })}
              />
              <input
                className="uga-input text-xs"
                value={project.tags.join(' ')}
                placeholder="标签（空格分隔）"
                onChange={e => patch({ tags: e.target.value.split(/\s+/).filter(Boolean) })}
              />
            </div>
            {project.type === 'article' ? (
              <ArticleStudio
                key={project.id}
                project={project}
                aiReady={aiReady}
                onChange={next => setProject(next)}
                onPersist={persistProject}
              />
            ) : (
              <ImageTextStudio
                key={project.id}
                project={project}
                aiReady={aiReady}
                onChange={next => setProject(next)}
                onPersist={persistProject}
              />
            )}
          </section>

          {/* 发布记录与效果回填（M5） */}
          <section className="uga-card space-y-3 p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="uga-section-title">
                <span className="uga-icon-tile h-7 w-7 rounded-lg"><History className="h-3.5 w-3.5" /></span> 发布记录
              </h2>
              <button className="text-[11px] text-primary hover:underline" onClick={() => navigate('/publish')}>
                查看全部
              </button>
            </div>
            {jobs.length === 0 ? (
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                还没有发布记录。点右上角「发布」选择平台：可以只存草稿，也可以让 AI 生成各平台标题后一键发布。
              </p>
            ) : (
              <div className="space-y-2">
                {jobs.map(job => (
                  <div key={job.id} className="rounded-lg border p-2.5 text-[11px]">
                    <div className="mb-1.5 flex items-center gap-2">
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">{job.kind === 'draft' ? '存草稿' : '发布'}</span>
                      <span className="text-muted-foreground">{formatRelative(job.finishedAt || job.startedAt || Date.now())}</span>
                      <span className="ml-auto text-muted-foreground">
                        成功 {job.results.filter(r => r.success).length}/{job.results.length}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {job.results.map(result => (
                        <div key={result.platform} className="flex items-start gap-1.5">
                          {result.success ? (
                            <CheckCircle2 className="mt-0.5 h-3 w-3 flex-shrink-0 text-emerald-600" />
                          ) : (
                            <XCircle className="mt-0.5 h-3 w-3 flex-shrink-0 text-red-600" />
                          )}
                          <span className="w-20 flex-shrink-0 truncate">{platforms.find(p => p.id === result.platform)?.name || result.platform}</span>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">
                            {result.success
                              ? result.draftOnly
                                ? '已存草稿'
                                : result.postUrl || '已发布'
                              : result.error || result.message || '发布失败'}
                          </span>
                          {result.success && result.postUrl && !result.draftOnly && (
                            <button
                              className="flex-shrink-0 text-primary hover:underline"
                              onClick={() => chrome.tabs.create({ url: result.postUrl! }).catch(() => {})}
                            >
                              打开
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="border-t pt-3">
              <h3 className="mb-2 text-xs font-medium">效果数据回填</h3>
              {snapshots.length > 0 && (
                <div className="mb-2 space-y-1 text-[11px] text-muted-foreground">
                  {snapshots.slice(-3).reverse().map(snap => (
                    <div key={snap.id} className="flex items-center gap-2">
                      <span className="w-20 truncate">{platforms.find(p => p.id === snap.platform)?.name || snap.platform}</span>
                      <span>阅读 {snap.views ?? '—'} · 赞 {snap.likes ?? '—'} · 评 {snap.comments ?? '—'}</span>
                      <span className="ml-auto rounded bg-muted px-1 text-[10px]">{SOURCE_LABEL[snap.source] || snap.source}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <select
                  className="uga-input h-8 w-28 text-[11px]"
                  value={backfillPlatform}
                  onChange={e => setBackfillPlatform(e.target.value)}
                >
                  <option value="">选择平台</option>
                  {platformOptions.map(pid => (
                    <option key={pid} value={pid}>
                      {platforms.find(p => p.id === pid)?.name || pid}
                    </option>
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
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                阅读/点赞可从各平台后台抄过来；CSDN、掘金、知乎会在增长页「刷新数据」时自动取数。
              </p>
            </div>
          </section>
        </div>

        <div className="space-y-3">
          {project.type === 'article' && potential && (
            <PotentialCheckCard
              check={potential}
              onAction={handlePotentialAction}
              footer={
                <button
                  className="uga-btn-secondary mt-3 w-full px-2 py-1.5 text-[11px]"
                  onClick={() => void savePotential()}
                  disabled={saving}
                  title="发布并回填阅读数据后，增长页会用这份结果做校准"
                >
                  保存本次自检（用于发布后校准）
                </button>
              }
            />
          )}

          <section className="uga-card p-4">
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
              <Sparkles className="h-3.5 w-3.5" /> AI 采信分 {aiJudgement ? <span className="text-[10px] font-normal text-muted-foreground">含 AI 评审</span> : null}
            </h2>
            {aeo && (
              <>
                <div className="flex items-end gap-2">
                  <span className="text-3xl font-semibold tabular-nums">{aeo.total}</span>
                  <span className="pb-1 text-[11px] text-muted-foreground">/ 100</span>
                </div>
                <div className="mt-3 space-y-1.5 text-[11px]">
                  {([
                    ['答案可抽取', aeo.dims.answerability],
                    ['结构完整', aeo.dims.structure],
                    ['实体一致', aeo.dims.entity],
                    ['证据密度', aeo.dims.evidence],
                    ['新鲜度', aeo.dims.freshness],
                  ] as const).map(([label, value]) => (
                    <div key={label} className="flex items-center gap-2">
                      <span className="w-20 flex-shrink-0 text-muted-foreground">{label}</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${value}%` }} />
                      </div>
                      <span className="w-7 text-right tabular-nums">{value}</span>
                    </div>
                  ))}
                </div>
                {aeo.issues.length > 0 && (
                  <ul className="mt-3 space-y-1.5 text-[11px] text-amber-700">
                    {aeo.issues.map(issue => (
                      <li key={issue.id} className="flex items-start gap-2">
                        <span className="flex-1 leading-relaxed">· {issue.message}</span>
                        <button
                          className="flex-shrink-0 text-primary hover:underline disabled:opacity-50"
                          disabled={aeoBusy !== null}
                          onClick={() => void fixIssue(issue)}
                          title={issue.fix === 'add_summary' ? '用 AI 补一段可直接摘录的摘要' : '按这条建议定向修订正文'}
                        >
                          {issue.fix === 'add_summary' ? '补摘要' : 'AI 修复'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex gap-1.5">
                  <button
                    className="uga-btn-secondary flex-1 px-2 py-1.5 text-[11px]"
                    disabled={aeoBusy !== null}
                    onClick={() => void runJudge()}
                  >
                    {aeoBusy === 'judge' ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                    AI 评审
                  </button>
                  <button
                    className="uga-btn-secondary flex-1 px-2 py-1.5 text-[11px]"
                    disabled={aeoBusy !== null}
                    onClick={() => void runSimulate()}
                  >
                    {aeoBusy === 'simulate' ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                    预演 AI 回答
                  </button>
                </div>
                {simulate && (
                  <div className="mt-3 space-y-2 border-t pt-3 text-[11px]">
                    <p className="font-medium">
                      预演 AI 回答 · 采信分 {simulate.score}
                    </p>
                    <ul className="space-y-1.5">
                      {simulate.queries.map((query, index) => (
                        <li key={index} className="rounded-lg border p-2">
                          <p className="flex items-start gap-1.5">
                            <span className={query.answered ? 'text-emerald-600' : 'text-amber-600'}>{query.answered ? '✓' : '✗'}</span>
                            <span className="font-medium">{query.q}</span>
                          </p>
                          {query.answered && query.quote && (
                            <p className="mt-1 text-muted-foreground">可引用：「{query.quote}」</p>
                          )}
                          {!query.answered && query.gap && <p className="mt-1 text-amber-700">缺口：{query.gap}</p>}
                        </li>
                      ))}
                    </ul>
                    {simulate.suggestions.length > 0 && (
                      <div>
                        <p className="mb-1 font-medium">改进建议</p>
                        <ul className="space-y-0.5 text-muted-foreground">
                          {simulate.suggestions.map((suggestion, index) => (
                            <li key={index}>· {suggestion}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          <section className="uga-card p-4">
            <h2 className="mb-2 text-sm font-medium">发布平台组</h2>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {presets.map(preset => {
                const active = resolvePresetPlatforms(
                  presets,
                  { id: 'main', hiddenPlatformIds: [] },
                  selectedPlatformIds,
                  project.type
                ).preset?.id === preset.id
                return (
                  <button
                    key={preset.id}
                    className={`rounded-md border px-2 py-1 text-[11px] ${active ? 'border-primary/50 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50'}`}
                    onClick={async () => {
                      const prefs = await getPlatformPrefs()
                      const authed = useConsoleStore.getState().platforms.filter(x => x.isAuthenticated).map(x => x.id)
                      const resolved = resolvePresetPlatforms(presets, prefs, authed, project.type)
                      setSelectedPlatformIds(resolved.platformIds)
                    }}
                  >
                    {preset.name}
                  </button>
                )
              })}
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              已选 {selectedPlatformIds.length} 个平台；点「发布」会先做预检，在「设置 → 平台分组」可自定义推荐组与收纳平台。
            </p>
          </section>

          <section className="uga-card p-4">
            <h2 className="mb-2 text-sm font-medium">引用资料（{project.knowledgeRefs.length}）</h2>
            {project.knowledgeRefs.length === 0 ? (
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                这篇没有引用知识库资料。到「知识库」导入品牌档案和产品资料后，重新生成会自动引用并显示在这里。
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {project.knowledgeRefs.map(ref => (
                  <span key={ref.refId} className="rounded border bg-muted/40 px-1.5 py-0.5 text-[10.5px] text-muted-foreground" title={`${ref.kind} · ${ref.refId}`}>
                    {ref.refId} · {ref.title}
                  </span>
                ))}
              </div>
            )}
            {missedScopeDocs.length > 0 && (
              <p className="mt-2 text-[10.5px] leading-relaxed text-amber-700">
                选中的资料本次未命中任何片段：{missedScopeDocs.map(doc => doc.title).join('、')}（可在「知识库」补充同主题内容或放宽引用范围）
              </p>
            )}
          </section>

          <section className="uga-card p-4">
            <h2 className="mb-1.5 text-sm font-medium">本项目算力</h2>
            <UsageMeter projectId={project.id} />
          </section>

          <section className="uga-card p-4 text-[11px] leading-relaxed text-muted-foreground">
            当前编辑会自动暂存；点「保存」写入知识库（生成内容资产）。发布后到「增长」看效果、记线索、做复盘。
          </section>
        </div>
      </div>

      <PublishPreflightDrawer
        open={drawerOpen}
        project={project}
        platformIds={selectedPlatformIds.length ? selectedPlatformIds : platforms.filter(p => p.isAuthenticated).map(p => p.id)}
        aiReady={aiReady}
        busy={publishing || renderingCards}
        onClose={() => setDrawerOpen(false)}
        onPublish={(mode, ids) => void runPublish(mode, ids)}
        onGenerateCards={() => void renderCards()}
        onExportPack={() => void exportPack()}
      />
    </div>
  )
}
