import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CopyCheck, Loader2, Send, Sparkles } from 'lucide-react'
import { scoreAeo, isLocalToolPlatform, type ContentProject } from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { getProject, nextVersion, saveProject } from '../../lib/content/project-service'
import type { Article } from '../lib/types'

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

export function ProjectWorkbench() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const setNotice = useConsoleStore(s => s.setNotice)
  const [project, setProject] = useState<ContentProject | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let alive = true
    getProject(id)
      .then(p => {
        if (alive) setProject(p)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [id])

  const aeo = useMemo(() => {
    if (!project) return null
    return scoreAeo({
      type: project.type,
      title: project.title,
      summary: project.summary,
      markdown: project.master.markdown,
      imageText: project.master.imageText,
    })
  }, [project])

  if (loading) {
    return <p className="py-16 text-center text-xs text-muted-foreground"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></p>
  }
  if (!project) {
    return (
      <div className="py-16 text-center text-sm text-muted-foreground">
        内容不存在或已删除。
        <button className="ml-2 text-primary hover:underline" onClick={() => navigate('/')}>返回创作</button>
      </div>
    )
  }

  const patch = (next: Partial<ContentProject>) => setProject({ ...project, ...next })
  const patchImageText = (patchDraft: Partial<NonNullable<ContentProject['master']['imageText']>>) => {
    if (!project.master.imageText) return
    setProject({ ...project, master: { ...project.master, imageText: { ...project.master.imageText, ...patchDraft, updatedAt: Date.now() } } })
  }

  const save = async (): Promise<ContentProject | null> => {
    setSaving(true)
    try {
      const saved = await saveProject(project)
      setProject(saved)
      return saved
    } catch (error) {
      setNotice({ kind: 'error', text: `保存失败：${(error as Error).message}` })
      return null
    } finally {
      setSaving(false)
    }
  }

  const goPublish = async () => {
    const saved = await save()
    if (!saved) return
    if (saved.type === 'imagetext') {
      setNotice({ kind: 'info', text: '图文发布将在发布引擎升级后接入；当前可先复制卡片文案或通过导出使用' })
      return
    }
    const article: Article = {
      title: saved.title,
      summary: saved.summary,
      tags: saved.tags,
      markdown: saved.master.markdown || '',
      content: saved.master.markdown || '',
      html: saved.master.html,
      cover: saved.master.cover,
      source: { platform: 'ai' },
    }
    const store = useConsoleStore.getState()
    store.setArticle(article)
    if (store.selectedPlatforms.length === 0) {
      const ids = store.platforms.filter(p => p.isAuthenticated && !isLocalToolPlatform(p.id)).map(p => p.id)
      if (ids.length) store.setSelected(ids)
    }
    navigate('/publish')
  }

  const makeNext = async () => {
    const saved = await save()
    if (!saved) return
    const next = await nextVersion(saved)
    setNotice({ kind: 'ok', text: `已创建第 ${next.version} 版，可修改后重新发布` })
    navigate(`/project/${next.id}`)
  }

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-4">
      <div className="flex items-center gap-2 text-xs">
        <button className="uga-btn-ghost px-2 py-1" onClick={() => navigate('/')}>
          <ArrowLeft className="h-3.5 w-3.5" /> 返回创作
        </button>
        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{STATUS_LABEL[project.status]}</span>
        <span className="text-muted-foreground">v{project.version}</span>
        <div className="ml-auto flex items-center gap-2">
          <button className="uga-btn-secondary px-3 py-1.5" onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CopyCheck className="h-3.5 w-3.5" />}
            保存
          </button>
          <button className="uga-btn-ghost px-3 py-1.5" onClick={() => void makeNext()}>
            基于此出新版
          </button>
          <button className="uga-btn-primary px-3 py-1.5" onClick={() => void goPublish()}>
            <Send className="h-3.5 w-3.5" /> 去发布
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <section className="uga-card space-y-3 p-5">
            <input
              className="uga-input text-base font-semibold"
              value={project.title}
              placeholder="标题"
              onChange={e => patch({ title: e.target.value })}
            />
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
              <textarea
                className="uga-input min-h-[460px] font-mono text-[12px] leading-relaxed"
                value={project.master.markdown || ''}
                placeholder="Markdown 正文"
                onChange={e => patch({ master: { ...project.master, markdown: e.target.value } })}
              />
            ) : (
              <div className="space-y-3">
                <textarea
                  className="uga-input min-h-24 text-xs"
                  value={project.master.imageText?.caption || ''}
                  placeholder="图文正文文案"
                  onChange={e => patchImageText({ caption: e.target.value })}
                />
                {(project.master.imageText?.pages || []).map((page, index) => (
                  <div key={page.id || index} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[160px_minmax(0,1fr)]">
                    <input
                      className="uga-input text-xs"
                      value={page.heading}
                      placeholder={`第 ${index + 1} 页结论`}
                      onChange={e => {
                        const pages = (project.master.imageText?.pages || []).map(p => (p.id === page.id ? { ...p, heading: e.target.value } : p))
                        patchImageText({ pages })
                      }}
                    />
                    <input
                      className="uga-input text-xs"
                      value={page.body}
                      placeholder="一句解释"
                      onChange={e => {
                        const pages = (project.master.imageText?.pages || []).map(p => (p.id === page.id ? { ...p, body: e.target.value } : p))
                        patchImageText({ pages })
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="space-y-3">
          <section className="uga-card p-4">
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
              <Sparkles className="h-3.5 w-3.5" /> AI 采信分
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
                      <li key={issue.id}>· {issue.message}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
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
          </section>

          <section className="uga-card p-4 text-[11px] leading-relaxed text-muted-foreground">
            当前编辑会自动暂存；点「保存」写入知识库（生成内容资产）。下一里程碑将接入平台推荐组、预检与一键发布到草稿箱/直发。
          </section>
        </div>
      </div>
    </div>
  )
}
