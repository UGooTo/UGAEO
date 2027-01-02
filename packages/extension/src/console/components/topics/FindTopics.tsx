import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  buildKnowledgeRoi,
  type HotBoard,
  type HotContext,
  type HotItem,
  type HotPlatformId,
  type TopicIdea,
  type TopicStatus,
  type ViralExtractTemplate,
  type ViralTemplate,
  type ViralTopicIdea,
} from '@ugaeo/core'
import { useConsoleStore } from '../../lib/store'
import { fetchHotBoards } from '../../../lib/hotlist/service'
import { deleteTopicIdea, listTopicIdeas, newTopicIdea, saveTopicIdea } from '../../../lib/db/topic-ideas'
import { listMyTemplates, saveMyTemplate } from '../../../lib/db/viral-templates'
import { getBrandProfile } from '../../../lib/db/knowledge'
import { listProjects } from '../../../lib/content/project-service'
import { listLeads } from '../../../lib/db/leads'
import { listSnapshots } from '../../../lib/db/metrics'
import { HotBoardGrid, hotFavoriteKey } from './HotBoardGrid'
import { TopicList, type ExtractCandidate, type TopicFilter } from './TopicList'
import { persistDraftNow, usePersistentState } from '../../lib/drafts'

interface TopicRecommendState {
  ideas: ViralTopicIdea[]
  /** 生成时的输入签名：依据没变时沿用结果，不重复消耗算力 */
  signature: string
  at: number
  collapsed: boolean
}

const EMPTY_RECOMMEND: TopicRecommendState = { ideas: [], signature: '', at: 0, collapsed: false }
const RECOMMEND_CACHE_MS = 30 * 60 * 1000

export interface FindTopicsUsePayload {
  title: string
  hotContext?: HotContext
  topicId?: string
}

export function FindTopics({ onUse }: { onUse: (payload: FindTopicsUsePayload) => void }) {
  const setNotice = useConsoleStore(s => s.setNotice)
  const [boards, setBoards] = useState<HotBoard[]>([])
  const [hotLoading, setHotLoading] = useState(true)
  // 选中的热榜平台、选题筛选、AI 推荐结果都持久化：切页 / 刷新回来不重来
  const [activePlatform, setActivePlatform] = usePersistentState<HotPlatformId | 'all'>(
    'topics:activePlatform',
    'all',
    { label: '找选题 · 当前热榜' }
  )
  const [topics, setTopics] = useState<TopicIdea[]>([])
  const [filter, setFilter] = usePersistentState<TopicFilter>('topics:filter', 'todo', {
    label: '找选题 · 选题筛选',
  })
  const [recommendState, setRecommendState] = usePersistentState<TopicRecommendState>(
    'topics:recommend',
    EMPTY_RECOMMEND,
    { label: '找选题 · AI 推荐结果' }
  )
  const [recommendBusy, setRecommendBusy] = useState(false)
  const [extractBusy, setExtractBusy] = useState(false)
  const [candidates, setCandidates] = useState<ExtractCandidate[]>([])
  const [templatesCount, setTemplatesCount] = useState(0)

  const refreshHot = useCallback(
    async (force = false) => {
      setHotLoading(true)
      try {
        setBoards(await fetchHotBoards(undefined, { force }))
      } catch (error) {
        setNotice({ kind: 'error', text: `热榜获取失败：${(error as Error).message}` })
      } finally {
        setHotLoading(false)
      }
    },
    [setNotice]
  )

  const loadTopics = useCallback(async () => {
    setTopics(await listTopicIdeas().catch(() => []))
  }, [])

  const loadCandidates = useCallback(async () => {
    const [projects, snapshots] = await Promise.all([
      listProjects().catch(() => []),
      listSnapshots().catch(() => []),
    ])
    // 每个（项目 × 平台）取最新快照，再按项目汇总阅读
    const latest = new Map<string, { at: number; views: number }>()
    for (const snap of snapshots) {
      const key = `${snap.projectId}|${snap.platform}`
      const current = latest.get(key)
      if (!current || snap.at > current.at) latest.set(key, { at: snap.at, views: snap.views || 0 })
    }
    const viewsByProject = new Map<string, number>()
    for (const [key, value] of latest) {
      const projectId = key.split('|')[0]
      viewsByProject.set(projectId, (viewsByProject.get(projectId) || 0) + value.views)
    }
    const list: ExtractCandidate[] = projects
      .filter(p => (p.master.markdown || '').trim() && (viewsByProject.get(p.id) || 0) > 0)
      .map(p => ({ id: p.id, title: p.title || '未命名内容', views: viewsByProject.get(p.id) }))
      .sort((a, b) => (b.views || 0) - (a.views || 0))
      .slice(0, 8)
    setCandidates(list)
  }, [])

  useEffect(() => {
    void loadTopics()
    void loadCandidates()
    void refreshHot(false)
    listMyTemplates()
      .then(list => setTemplatesCount(list.length))
      .catch(() => undefined)
  }, [loadTopics, loadCandidates, refreshHot])

  const favoriteKeys = useMemo(
    () =>
      new Set(
        topics
          .filter(topic => topic.hotContext)
          .map(topic => hotFavoriteKey(topic.hotContext!.platform, topic.hotContext!.title))
      ),
    [topics]
  )

  const buildHotContext = (board: HotBoard, item: HotItem): HotContext => ({
    platform: board.platform,
    rank: item.rank,
    title: item.title,
    ...(item.heat ? { heat: item.heat } : {}),
    ...(item.url ? { url: item.url } : {}),
    fetchedAt: board.fetchedAt || Date.now(),
  })

  const useHotItem = (board: HotBoard, item: HotItem) => {
    onUse({ title: item.title, hotContext: buildHotContext(board, item) })
  }

  const favoriteHotItem = async (board: HotBoard, item: HotItem) => {
    const key = hotFavoriteKey(board.platform, item.title)
    if (favoriteKeys.has(key)) {
      setNotice({ kind: 'info', text: '这条热点已经在选题库里了' })
      return
    }
    try {
      await saveTopicIdea(
        newTopicIdea({
          title: item.title,
          source: 'hot',
          platform: board.platform,
          hotContext: buildHotContext(board, item),
        })
      )
      await loadTopics()
      setFilter('todo')
      setNotice({ kind: 'ok', text: '已收藏到选题库（待做）' })
    } catch (error) {
      setNotice({ kind: 'error', text: `收藏失败：${(error as Error).message}` })
    }
  }

  const useTopic = (topic: TopicIdea) => {
    if (topic.status === 'todo') {
      saveTopicIdea({ ...topic, status: 'writing', updatedAt: Date.now() })
        .then(loadTopics)
        .catch(() => undefined)
    }
    onUse({
      title: topic.title,
      ...(topic.hotContext ? { hotContext: topic.hotContext } : {}),
      topicId: topic.id,
    })
  }

  const addTopic = async (title: string) => {
    await saveTopicIdea(newTopicIdea({ title, source: 'manual' }))
    await loadTopics()
    setFilter('todo')
  }

  const changeStatus = async (topic: TopicIdea, status: TopicStatus) => {
    await saveTopicIdea({ ...topic, status, updatedAt: Date.now() })
    await loadTopics()
  }

  const removeTopic = async (topic: TopicIdea) => {
    if (!window.confirm(`删除选题「${topic.title}」？`)) return
    await deleteTopicIdea(topic.id)
    await loadTopics()
  }

  const recommend = async (seed?: string, opts?: { force?: boolean }) => {
    if (recommendBusy) return
    const direction = (seed || '').trim()
    const hotTitles = boards
      .flatMap(board => board.items.slice(0, 4).map(item => `[${board.name}] ${item.title}`))
      .slice(0, 12)
    setRecommendBusy(true)
    try {
      const [brand, projects, leads] = await Promise.all([
        getBrandProfile().catch(() => null),
        listProjects().catch(() => []),
        listLeads().catch(() => []),
      ])
      const roi = buildKnowledgeRoi(projects, leads)
      const gaps = roi.gaps.map(gap => gap.text).slice(0, 6)
      const leadQuestions = leads
        .map(lead => [lead.product, lead.text].filter(Boolean).join('：').trim())
        .filter(Boolean)
        .slice(0, 6)
      const highPerformers = candidates.map(item => item.title).slice(0, 6)

      // 没有任何依据时不发请求：先让用户给一点内容（收藏热点 / 写个方向 / 补品牌资料），
      // 避免把「没内容」误报成「模型出错」。
      if (!hotTitles.length && !gaps.length && !leadQuestions.length && !highPerformers.length && !direction) {
        setNotice({
          kind: 'info',
          text: 'AI 推荐选题需要先有一点依据：在左侧热点里点星标收藏一条，或在上方「记一个选题」里写下方向 / 关键词，再点「AI 推荐选题」。',
        })
        return
      }

      const brandText = brand ? [brand.brandName, brand.oneLiner].filter(Boolean).join('：') : undefined
      const signature = JSON.stringify({
        hotTitles,
        direction,
        brand: brandText || '',
        gaps,
        leadQuestions,
        highPerformers,
      })

      // 同样的依据 30 分钟内再点：直接展示上次结果，不重复调用模型消耗算力；
      // 想换一批请点结果面板右上角「换一批」。
      if (
        !opts?.force &&
        recommendState.ideas.length > 0 &&
        recommendState.signature === signature &&
        Date.now() - recommendState.at < RECOMMEND_CACHE_MS
      ) {
        if (recommendState.collapsed) setRecommendState(prev => ({ ...prev, collapsed: false }))
        setNotice({ kind: 'info', text: '沿用上次 AI 推荐（依据没变，没有重复消耗算力）；想换一批点面板上的「换一批」' })
        return
      }

      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: {
          type: 'viralTopics',
          hotTitles,
          ...(direction ? { topicSeed: direction } : {}),
          ...(brandText ? { brand: brandText } : {}),
          gaps,
          leadQuestions,
          highPerformers,
        },
      })
      if (!response?.ok) throw new Error(response?.error || 'AI 推荐失败')
      const list = Array.isArray(response.data) ? (response.data as ViralTopicIdea[]) : []
      if (!list.length) throw new Error('AI 没有返回可用选题，请重试')
      const next: TopicRecommendState = { ideas: list, signature, at: Date.now(), collapsed: false }
      setRecommendState(next)
      // 立即落盘：即使用户在等待时切走页面，这次花算力拿到的结果也不会丢
      persistDraftNow('topics:recommend', next, '找选题 · AI 推荐结果')
      setNotice({ kind: 'ok', text: `AI 推荐了 ${list.length} 个选题，可收藏或直接去写作` })
    } catch (error) {
      const message = (error as Error).message || 'AI 推荐失败'
      const notReady = /API Key|未开启/.test(message)
      const modelIssue = !notReady && /思考内容|空内容|换用非思考模型|模型/.test(message)
      const hint = notReady
        ? '（到「设置 → AI 设置」填入 API Key 即可）'
        : modelIssue
          ? '（可到「设置 → AI 设置 → 分功能模型」给「找选题」单独指定一个模型）'
          : ''
      setNotice({ kind: 'error', text: `AI 推荐选题失败：${message}${hint}` })
    } finally {
      setRecommendBusy(false)
    }
  }

  const saveIdea = async (idea: ViralTopicIdea) => {
    await saveTopicIdea(
      newTopicIdea({
        title: idea.title,
        source: 'ai',
        ...(idea.angle ? { angle: idea.angle } : {}),
        ...(idea.audience ? { audience: idea.audience } : {}),
        ...(idea.platform ? { platform: idea.platform } : {}),
      })
    )
    setRecommendState(prev => ({ ...prev, ideas: prev.ideas.filter(item => item.title !== idea.title) }))
    await loadTopics()
    setFilter('todo')
    setNotice({ kind: 'ok', text: '已收藏到选题库（待做）' })
  }

  const useIdea = async (idea: ViralTopicIdea) => {
    const topic = newTopicIdea({
      title: idea.title,
      source: 'ai',
      status: 'writing',
      ...(idea.angle ? { angle: idea.angle } : {}),
      ...(idea.audience ? { audience: idea.audience } : {}),
      ...(idea.platform ? { platform: idea.platform } : {}),
    })
    await saveTopicIdea(topic)
    setRecommendState(prev => ({ ...prev, ideas: prev.ideas.filter(item => item.title !== idea.title) }))
    await loadTopics()
    onUse({ title: idea.title, topicId: topic.id })
  }

  const extract = async (projectId: string) => {
    if (extractBusy) return
    setExtractBusy(true)
    try {
      const projects = await listProjects().catch(() => [])
      const project = projects.find(item => item.id === projectId)
      const markdown = project?.master.markdown || ''
      if (!project || !markdown.trim()) throw new Error('这篇内容没有文章正文，暂不支持拆解')
      const views = candidates.find(item => item.id === projectId)?.views
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: {
          type: 'viralExtract',
          title: project.title || '未命名内容',
          markdown,
          ...(views !== undefined ? { views } : {}),
        },
      })
      if (!response?.ok) throw new Error(response?.error || 'AI 拆解失败')
      const templates = Array.isArray(response.data) ? (response.data as ViralExtractTemplate[]) : []
      if (!templates.length) throw new Error('AI 没有返回可用模板，请重试')
      const now = Date.now()
      for (const [index, tpl] of templates.entries()) {
        const record: ViralTemplate = {
          id: `mine-${now.toString(36)}-${index}`,
          kind: tpl.kind,
          name: tpl.name,
          formula: tpl.formula,
          ...(tpl.example ? { example: tpl.example } : {}),
          ...(tpl.description ? { description: tpl.description } : {}),
          platforms: [],
          source: 'mine',
          fromProjectId: projectId,
          createdAt: now,
          updatedAt: now,
        }
        await saveMyTemplate(record)
      }
      const count = await listMyTemplates()
        .then(list => list.length)
        .catch(() => templates.length)
      setTemplatesCount(count)
      setNotice({ kind: 'ok', text: `已拆出 ${templates.length} 条模板，存入「我的模板」` })
    } catch (error) {
      setNotice({ kind: 'error', text: `拆解失败：${(error as Error).message}` })
    } finally {
      setExtractBusy(false)
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <HotBoardGrid
        boards={boards}
        loading={hotLoading}
        activePlatform={activePlatform}
        onActivePlatform={setActivePlatform}
        favoriteKeys={favoriteKeys}
        onUse={useHotItem}
        onFavorite={(board, item) => void favoriteHotItem(board, item)}
        onRefresh={() => void refreshHot(true)}
      />
      <TopicList
        topics={topics}
        filter={filter}
        onFilter={setFilter}
        onAdd={title => void addTopic(title)}
        onUse={useTopic}
        onStatus={(topic, status) => void changeStatus(topic, status)}
        onDelete={topic => void removeTopic(topic)}
        recommendBusy={recommendBusy}
        onRecommend={(seed, opts) => void recommend(seed, opts)}
        ideas={recommendState.collapsed ? [] : recommendState.ideas}
        ideasCount={recommendState.ideas.length}
        ideasCollapsed={recommendState.collapsed}
        onToggleIdeas={() => setRecommendState(prev => ({ ...prev, collapsed: !prev.collapsed }))}
        onSaveIdea={idea => void saveIdea(idea)}
        onUseIdea={idea => void useIdea(idea)}
        extractBusy={extractBusy}
        extractCandidates={candidates}
        onExtract={projectId => void extract(projectId)}
        templatesCount={templatesCount}
      />
    </div>
  )
}
