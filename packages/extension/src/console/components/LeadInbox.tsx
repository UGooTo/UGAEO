import { useEffect, useMemo, useState } from 'react'
import { Loader2, Send, Trash2, UserPlus } from 'lucide-react'
import type { ContentProject, Lead, LeadStage } from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { deleteLead, listLeads } from '../../lib/db/leads'
import { listProjects } from '../../lib/db/projects'
import { extractLead, patchLead } from '../../lib/attribution/lead-ai'
import { formatRelative } from '../lib/format'
import { useDraftSnapshot } from '../lib/drafts'

const STAGES: Array<{ value: LeadStage; label: string }> = [
  { value: 'new', label: '待确认' },
  { value: 'contacted', label: '已联系' },
  { value: 'qualified', label: '有效' },
  { value: 'lost', label: '无效' },
  { value: 'won', label: '成交' },
]

const METHOD_LABEL: Record<string, { text: string; cls: string }> = {
  exact: { text: '精确', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  inferred: { text: '推断', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  manual: { text: '人工', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  unknown: { text: '未知', cls: 'bg-muted text-muted-foreground border-border' },
}

function replyDrafts(lead: Lead, projectTitle?: string): string[] {
  const name = lead.contact?.name ? `${lead.contact.name}，` : ''
  const topic = lead.product || projectTitle || '这个问题'
  const base = lead.intent || lead.text?.slice(0, 30) || '你的咨询'
  return [
    `${name}感谢咨询${topic}。针对「${base}」，我们整理了一份对应的方案与报价区间，方便的话留下微信或电话，我让顾问同事发你并约 15 分钟沟通。`,
    `${name}你好，看到你在${lead.platform ? '平台上' : '这里'}的留言了。${base}这块我们做过类似案例，可以先发你一份参考；你更想先了解价格还是落地步骤？`,
  ]
}

export function LeadInbox({ onChanged }: { onChanged?: () => void }) {
  const { platforms, setNotice } = useConsoleStore()
  const [leads, setLeads] = useState<Lead[]>([])
  const [projects, setProjects] = useState<ContentProject[]>([])
  const [ready, setReady] = useState(false)
  const [text, setText] = useState('')
  const [platform, setPlatform] = useState('')
  const [projectId, setProjectId] = useState('')
  const [busy, setBusy] = useState(false)
  const [draftsFor, setDraftsFor] = useState<string | null>(null)

  // 粘贴到一半的线索文本 / 来源 / 归属内容：切页、刷新后仍保留
  useDraftSnapshot<{ text: string; platform: string; projectId: string }>(
    'leads:inputDraft',
    { text, platform, projectId },
    {
      label: '线索收件箱 · 粘贴草稿',
      onRestore: stored => {
        if (typeof stored.text === 'string') setText(stored.text)
        if (typeof stored.platform === 'string') setPlatform(stored.platform)
        if (typeof stored.projectId === 'string') setProjectId(stored.projectId)
      },
    }
  )

  const reload = async () => {
    const [leadList, projectList] = await Promise.all([listLeads(), listProjects()])
    setLeads(leadList)
    setProjects(projectList)
    setReady(true)
  }

  useEffect(() => {
    reload().catch(() => setReady(true))
  }, [])

  const platformName = (id?: string) => (id ? platforms.find(p => p.id === id)?.name || id : '')
  const projectTitle = (id?: string) => (id ? projects.find(p => p.id === id)?.title || '' : '')
  const platformOptions = useMemo(
    () => Array.from(new Set([...platforms.map(p => p.id), ...leads.map(l => l.platform || '')].filter(Boolean))),
    [platforms, leads]
  )

  const submit = async (useAI: boolean) => {
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      const result = await extractLead({
        text,
        platform: platform || undefined,
        projectId: projectId || undefined,
        useAI,
      })
      if (!result.ok) {
        setNotice({ kind: 'error', text: result.error || '保存线索失败' })
        return
      }
      if (result.duplicate) {
        setNotice({ kind: 'info', text: '已有相同联系方式的线索，未重复保存；可在下方列表里直接改状态或金额' })
      } else {
        setText('')
        setNotice({
          kind: 'ok',
          text: useAI && result.aiUsed ? 'AI 已抽取线索并保存' : '已按原文保存线索（未使用 AI）',
        })
      }
      await reload()
      onChanged?.()
    } catch (error) {
      setNotice({ kind: 'error', text: `保存失败：${(error as Error).message}` })
    } finally {
      setBusy(false)
    }
  }

  const update = async (id: string, patch: Parameters<typeof patchLead>[1]) => {
    await patchLead(id, patch)
    await reload()
    onChanged?.()
  }

  const remove = async (lead: Lead) => {
    if (!window.confirm('删除这条线索？')) return
    await deleteLead(lead.id)
    await reload()
    onChanged?.()
  }

  return (
    <div className="space-y-4">
      <section className="uga-card space-y-2 p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-medium">
          <UserPlus className="h-4 w-4" /> 粘贴评论 / 私信，抽取线索
        </h2>
        <textarea
          className="uga-input min-h-20 text-xs"
          placeholder="把平台上的评论、私信或聊天记录粘贴到这里；内容里带归因码（如 #ab12cd）会自动精确归属"
          value={text}
          onChange={e => setText(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <select className="uga-input h-8 w-28 text-[11px]" value={platform} onChange={e => setPlatform(e.target.value)}>
            <option value="">来源平台</option>
            {platformOptions.map(id => (
              <option key={id} value={id}>{platformName(id)}</option>
            ))}
          </select>
          <select className="uga-input h-8 w-44 text-[11px]" value={projectId} onChange={e => setProjectId(e.target.value)}>
            <option value="">自动判断归属</option>
            {projects.slice(0, 80).map(p => (
              <option key={p.id} value={p.id}>{p.title || '未命名内容'}</option>
            ))}
          </select>
          <button className="uga-btn-primary ml-auto px-3 py-1.5 text-[11px]" disabled={busy || !text.trim()} onClick={() => void submit(true)}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            AI 抽取并保存
          </button>
          <button className="uga-btn-secondary px-3 py-1.5 text-[11px]" disabled={busy || !text.trim()} onClick={() => void submit(false)}>
            仅保存原文
          </button>
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <h2 className="font-medium">线索列表（{leads.length}）</h2>
          <span className="text-[11px] text-muted-foreground">状态与金额会直接进入增长 KPI</span>
        </div>
        {!ready ? (
          <p className="py-6 text-center text-xs text-muted-foreground"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></p>
        ) : leads.length === 0 ? (
          <div className="uga-card p-8 text-center text-xs text-muted-foreground">
            还没有线索。发布并打开归因短链后这里会出现线索，也可以先粘贴第一条咨询。
          </div>
        ) : (
          leads.map(lead => {
            const method = METHOD_LABEL[lead.attribution.method] || METHOD_LABEL.unknown
            const showDrafts = draftsFor === lead.id
            const drafts = showDrafts ? replyDrafts(lead, projectTitle(lead.projectId)) : []
            return (
              <div key={lead.id} className="uga-card space-y-2 p-3 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded border px-1.5 py-0.5 text-[10px] ${method.cls}`} title={lead.attribution.reason}>
                    {method.text}
                  </span>
                  <select
                    className="uga-input h-7 w-20 text-[11px]"
                    value={lead.stage}
                    onChange={e => void update(lead.id, { stage: e.target.value as LeadStage })}
                  >
                    {STAGES.map(stage => (
                      <option key={stage.value} value={stage.value}>{stage.label}</option>
                    ))}
                  </select>
                  {lead.stage === 'won' && (
                    <input
                      className="uga-input h-7 w-20 text-[11px]"
                      placeholder="金额"
                      inputMode="numeric"
                      defaultValue={lead.amount ?? ''}
                      onBlur={e => {
                        const value = Number(e.target.value)
                        void update(lead.id, { amount: Number.isFinite(value) && value > 0 ? value : undefined })
                      }}
                    />
                  )}
                  {lead.platform && <span className="text-muted-foreground">{platformName(lead.platform)}</span>}
                  {lead.projectId && (
                    <a className="text-primary hover:underline" href={`#/project/${lead.projectId}`}>
                      {projectTitle(lead.projectId) || '关联内容'}
                    </a>
                  )}
                  <span className="ml-auto text-muted-foreground">{formatRelative(lead.createdAt)}</span>
                  <button className="text-muted-foreground hover:text-red-600" title="删除" onClick={() => void remove(lead)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {lead.intent && <p className="font-medium">{lead.intent}</p>}
                {lead.text && <p className="line-clamp-2 text-muted-foreground">{lead.text}</p>}
                {lead.contact && (
                  <p className="text-muted-foreground">
                    联系方式：
                    {[lead.contact.name, lead.contact.phone, lead.contact.wechat, lead.contact.email].filter(Boolean).join(' · ') || '无'}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">归属</span>
                  <select
                    className="uga-input h-7 w-44 text-[11px]"
                    value={lead.projectId || ''}
                    onChange={e => void update(lead.id, { projectId: e.target.value || undefined })}
                  >
                    <option value="">不归属任何内容</option>
                    {projects.slice(0, 80).map(p => (
                      <option key={p.id} value={p.id}>{p.title || '未命名内容'}</option>
                    ))}
                  </select>
                  <button className="text-primary hover:underline" onClick={() => setDraftsFor(showDrafts ? null : lead.id)}>
                    {showDrafts ? '收起建议回复' : '建议回复草稿'}
                  </button>
                </div>
                {showDrafts && (
                  <div className="space-y-1.5 rounded-lg border bg-muted/30 p-2">
                    {drafts.map((draft, index) => (
                      <div key={index} className="flex items-start gap-2">
                        <p className="flex-1 leading-relaxed">{draft}</p>
                        <button
                          className="uga-btn-secondary flex-shrink-0 px-2 py-0.5 text-[10px]"
                          onClick={() => {
                            navigator.clipboard?.writeText(draft).then(
                              () => setNotice({ kind: 'ok', text: '已复制回复草稿（不会自动发送）' }),
                              () => setNotice({ kind: 'error', text: '复制失败，请手动选择文本' })
                            )
                          }}
                        >
                          复制
                        </button>
                      </div>
                    ))}
                    <p className="text-[10px] text-muted-foreground">草稿只供参考与复制，扩展不会自动回复任何人。</p>
                  </div>
                )}
              </div>
            )
          })
        )}
      </section>
    </div>
  )
}
