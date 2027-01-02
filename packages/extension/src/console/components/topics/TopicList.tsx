import { useState } from 'react'
import { Lightbulb, Loader2, Plus, Sparkles, Trash2, Wand2 } from 'lucide-react'
import type { TopicIdea, TopicStatus, ViralTopicIdea } from '@ugaeo/core'
import { formatRelative } from '../../lib/format'
import { usePersistentState } from '../../lib/drafts'

export const TOPIC_SOURCE_LABEL: Record<TopicIdea['source'], string> = {
  hot: '热点',
  ai: 'AI',
  manual: '手动',
  gap: '缺口',
}

export const TOPIC_STATUS_LABEL: Record<TopicStatus, string> = {
  todo: '待做',
  writing: '写作中',
  done: '已完成',
  dropped: '已放弃',
}

export type TopicFilter = 'todo' | 'writing' | 'done'

const FILTERS: Array<{ id: TopicFilter; label: string }> = [
  { id: 'todo', label: '待做' },
  { id: 'writing', label: '写作中' },
  { id: 'done', label: '已完成' },
]

export interface ExtractCandidate {
  id: string
  title: string
  views?: number
}

interface Props {
  topics: TopicIdea[]
  filter: TopicFilter
  onFilter: (filter: TopicFilter) => void
  onAdd: (title: string) => void
  onUse: (topic: TopicIdea) => void
  onStatus: (topic: TopicIdea, status: TopicStatus) => void
  onDelete: (topic: TopicIdea) => void
  recommendBusy: boolean
  /**
   * 可带上输入框里还没提交的选题方向 / 关键词，AI 会按它来推荐。
   * force=true 表示「换一批」：即使依据没变也重新调用 AI（会消耗算力）。
   */
  onRecommend: (seed?: string, opts?: { force?: boolean }) => void
  /** 展开状态下展示的 AI 推荐结果 */
  ideas: ViralTopicIdea[]
  /** 已保存的 AI 推荐总数（收起后仍保留，可再次展开） */
  ideasCount: number
  ideasCollapsed: boolean
  onToggleIdeas: () => void
  onSaveIdea: (idea: ViralTopicIdea) => void
  onUseIdea: (idea: ViralTopicIdea) => void
  extractBusy: boolean
  extractCandidates: ExtractCandidate[]
  onExtract: (projectId: string) => void
  templatesCount: number
}

/** 选题库（v5.1）：手动 / 热点收藏 / AI 推荐 / 拆解我的内容 */
export function TopicList({
  topics,
  filter,
  onFilter,
  onAdd,
  onUse,
  onStatus,
  onDelete,
  recommendBusy,
  onRecommend,
  ideas,
  ideasCount,
  ideasCollapsed,
  onToggleIdeas,
  onSaveIdea,
  onUseIdea,
  extractBusy,
  extractCandidates,
  onExtract,
  templatesCount,
}: Props) {
  // 输入到一半的选题也存起来：切页 / 刷新回来还在
  const [draft, setDraft] = usePersistentState<string>('topics:input', '', { label: '找选题 · 选题输入草稿' })
  const [extractOpen, setExtractOpen] = useState(false)
  const [extractId, setExtractId] = useState('')

  const counts = {
    todo: topics.filter(t => t.status === 'todo').length,
    writing: topics.filter(t => t.status === 'writing').length,
    done: topics.filter(t => t.status === 'done').length,
  }
  const visible = topics
    .filter(t => t.status === filter)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))

  const add = () => {
    const title = draft.trim()
    if (!title) return
    onAdd(title)
    setDraft('')
  }

  return (
    <section className="uga-card flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-sm font-medium">
          <Lightbulb className="h-4 w-4 text-primary" />
          选题库
        </h2>
        <span className="text-[11px] text-muted-foreground">待做 {counts.todo} · 共 {topics.length}</span>
      </div>

      <div className="flex gap-1.5">
        <input
          className="uga-input h-8 flex-1 text-xs"
          placeholder="记一个选题，回车添加"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') add()
          }}
        />
        <button className="uga-btn-secondary h-8 px-2.5 text-xs" onClick={add} disabled={!draft.trim()} title="添加选题">
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          className="uga-btn-secondary px-2.5 py-1.5 text-[11px]"
          onClick={() => onRecommend(draft.trim())}
          disabled={recommendBusy}
          title="结合当前热点、品牌档案、资料缺口、线索问题与历史高表现推荐 5 个选题；输入框里有内容时也会当作选题方向。依据没变时沿用上次结果，不重复消耗算力"
        >
          {recommendBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {recommendBusy ? '推荐中…' : 'AI 推荐选题'}
        </button>
        {ideasCollapsed && ideasCount > 0 && (
          <button
            className="uga-btn-secondary px-2.5 py-1.5 text-[11px]"
            onClick={onToggleIdeas}
            title="AI 推荐结果已保留，点击展开"
          >
            查看上次推荐（{ideasCount}）
          </button>
        )}
        <button
          className="uga-btn-secondary px-2.5 py-1.5 text-[11px]"
          onClick={() => setExtractOpen(prev => !prev)}
          title="选一篇高表现内容，拆出结构与标题模板存进「我的模板」"
        >
          <Wand2 className="h-3.5 w-3.5" />
          拆解我的内容
        </button>
        {templatesCount > 0 && (
          <span className="text-[10.5px] text-muted-foreground">我的模板 {templatesCount}</span>
        )}
      </div>

      {extractOpen && (
        <div className="space-y-2 rounded-lg border bg-background p-2.5">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            选一篇有回填数据的高表现文章，AI 拆出 1 条结构模板 + 1 条标题公式，存进「我的模板」。
          </p>
          {extractCandidates.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">还没有带阅读数据的已发布文章。先发布并在工作台回填数据后再来拆解。</p>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                className="uga-input h-8 min-w-0 flex-1 text-[11px]"
                value={extractId}
                onChange={e => setExtractId(e.target.value)}
              >
                <option value="">选择一篇高表现内容</option>
                {extractCandidates.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                    {item.views !== undefined ? `（阅读 ${item.views}）` : ''}
                  </option>
                ))}
              </select>
              <button
                className="uga-btn-primary h-8 px-2.5 text-[11px]"
                disabled={!extractId || extractBusy}
                onClick={() => onExtract(extractId)}
              >
                {extractBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                {extractBusy ? '拆解中…' : '生成模板'}
              </button>
            </div>
          )}
        </div>
      )}

      {ideas.length > 0 && !ideasCollapsed && (
        <div className="space-y-1.5 rounded-lg border border-primary/25 bg-primary/5 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-primary">AI 推荐 · {ideas.length} 条</span>
            <span className="ml-auto flex items-center gap-2">
              <button
                className="text-[10.5px] text-primary hover:underline disabled:opacity-50"
                onClick={() => onRecommend(draft.trim(), { force: true })}
                disabled={recommendBusy}
                title="按当前依据重新调用 AI 换一批（会再消耗一次算力）"
              >
                换一批
              </button>
              <button className="text-[10.5px] text-muted-foreground hover:text-foreground" onClick={onToggleIdeas}>
                收起
              </button>
            </span>
          </div>
          <ul className="space-y-1.5">
            {ideas.map(idea => (
              <li key={idea.title} className="rounded-md border bg-background p-2 text-[11px]">
                <p className="font-medium leading-snug">{idea.title}</p>
                <p className="mt-0.5 leading-relaxed text-muted-foreground">{idea.angle}</p>
                {idea.reason && <p className="mt-0.5 leading-relaxed text-muted-foreground/80">理由：{idea.reason}</p>}
                <div className="mt-1 flex items-center gap-2">
                  {idea.platform && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{idea.platform}</span>}
                  {idea.audience && <span className="truncate text-[10px] text-muted-foreground">{idea.audience}</span>}
                  <button className="ml-auto text-primary hover:underline" onClick={() => onSaveIdea(idea)}>
                    收藏
                  </button>
                  <button className="text-primary hover:underline" onClick={() => onUseIdea(idea)}>
                    去写作
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-1.5 border-t pt-2.5">
        {FILTERS.map(item => (
          <button
            key={item.id}
            className={`rounded-md border px-2 py-1 text-[11px] ${
              filter === item.id ? 'border-primary/50 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50'
            }`}
            onClick={() => onFilter(item.id)}
          >
            {item.label} {counts[item.id]}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="py-6 text-center text-[11px] leading-relaxed text-muted-foreground">
          {filter === 'todo'
            ? '还没有待做选题。从左边热点里点星标收藏，或在上方输入框写个方向再点「AI 推荐选题」。'
            : filter === 'writing'
              ? '还没有写作中的选题。点选题标题或「去写作」开始。'
              : '还没有完成的选题。'}
        </p>
      ) : (
        <ul className="max-h-[430px] space-y-1.5 overflow-y-auto pr-0.5">
          {visible.map(topic => (
            <li key={topic.id} className="rounded-lg border bg-background p-2 text-[11px]">
              <div className="flex items-start gap-1.5">
                <button
                  className="min-w-0 flex-1 text-left font-medium leading-snug hover:text-primary"
                  title="去写作"
                  onClick={() => onUse(topic)}
                >
                  {topic.title}
                </button>
                <button
                  className="flex-shrink-0 rounded p-0.5 text-muted-foreground hover:text-red-500"
                  title="删除选题"
                  onClick={() => onDelete(topic)}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
              {topic.angle && <p className="mt-0.5 line-clamp-2 leading-relaxed text-muted-foreground">{topic.angle}</p>}
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                <span className="rounded bg-muted px-1.5 py-0.5">{TOPIC_SOURCE_LABEL[topic.source]}</span>
                {topic.platform && <span>{topic.platform}</span>}
                <span>{formatRelative(topic.updatedAt)}</span>
                <select
                  className="ml-auto rounded border bg-background px-1 py-0.5 text-[10px] text-muted-foreground"
                  value={topic.status}
                  onChange={e => {
                    const next = e.target.value as TopicStatus
                    if (next === 'todo' || next === 'writing' || next === 'done' || next === 'dropped') onStatus(topic, next)
                  }}
                  title="修改状态"
                >
                  {(Object.keys(TOPIC_STATUS_LABEL) as TopicStatus[]).map(status => (
                    <option key={status} value={status}>
                      {TOPIC_STATUS_LABEL[status]}
                    </option>
                  ))}
                </select>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
