import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, FileUp, Globe, Loader2, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react'
import type { BrandDocKind, BrandProfile, KnowledgeDoc } from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { deleteKnowledgeDoc, getBrandProfile, listKnowledgeDocs, saveBrandProfile } from '../../lib/db/knowledge'
import { ingestBrandDoc } from '../../lib/knowledge/ingest'
import { extractFileText } from '../../lib/knowledge/file-import'
import { useDraftSnapshot } from '../lib/drafts'

const KINDS: Array<{ value: BrandDocKind; label: string }> = [
  { value: 'company', label: '企业介绍' },
  { value: 'brand', label: '品牌介绍' },
  { value: 'product', label: '产品介绍' },
  { value: 'service', label: '服务介绍' },
  { value: 'case', label: '客户案例' },
  { value: 'faq', label: '常见问题' },
  { value: 'other', label: '其他资料' },
]

const EMPTY_PROFILE: BrandProfile = {
  brandName: '',
  oneLiner: '',
  audience: [],
  offerings: [],
  differentiators: [],
  proofs: [],
  faq: [],
  cta: '',
  tabooClaims: [],
  updatedAt: 0,
}

function splitList(text: string): string[] {
  return text
    .split(/[\n,，、]+/)
    .map(item => item.trim())
    .filter(Boolean)
}

function joinList(list?: string[]): string {
  return (list || []).join('\n')
}

/**
 * 本地知识库（M2）：品牌资料 + 品牌档案 + 生成内容资产
 * 资料只存在本地 IndexedDB；生成时由后台检索注入，不在本页调用模型。
 */
export function KnowledgePage() {
  const { setNotice, extractFromActiveTab } = useConsoleStore()
  const [docs, setDocs] = useState<KnowledgeDoc[]>([])
  const [profile, setProfile] = useState<BrandProfile>({ ...EMPTY_PROFILE })
  const [ready, setReady] = useState(false)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<BrandDocKind>('company')
  const [raw, setRaw] = useState('')
  const [busy, setBusy] = useState(false)
  const [savingProfile, setSavingProfile] = useState(false)
  const [organizing, setOrganizing] = useState(false)
  const [importing, setImporting] = useState(false)

  const profileReadyRef = useRef(false)
  const profileSavedRef = useRef('')
  const profileRef = useRef(profile)
  profileRef.current = profile

  const refresh = useCallback(async () => {
    const [list, stored] = await Promise.all([listKnowledgeDocs(), getBrandProfile()])
    setDocs(list)
    if (stored) {
      const next = { ...EMPTY_PROFILE, ...stored }
      profileReadyRef.current = true
      profileSavedRef.current = JSON.stringify(next)
      setProfile(next)
    }
    setReady(true)
  }, [])

  useEffect(() => {
    refresh()
      .catch(() => setReady(true))
      .finally(() => {
        if (!profileReadyRef.current) profileReadyRef.current = true
      })
  }, [refresh])

  // 新增资料草稿：写一半切去别页 / 刷新回来还在
  useDraftSnapshot<{ title: string; kind: BrandDocKind; raw: string }>(
    'knowledge:docDraft',
    { title, kind, raw },
    {
      label: '知识库 · 新增资料草稿',
      onRestore: stored => {
        if (typeof stored.title === 'string') setTitle(stored.title)
        if (typeof stored.kind === 'string' && KINDS.some(item => item.value === stored.kind)) {
          setKind(stored.kind as BrandDocKind)
        }
        if (typeof stored.raw === 'string') setRaw(stored.raw)
      },
    }
  )

  // 品牌档案编辑自动存库（防抖 600ms）：改一半也不会因为切页丢失
  useEffect(() => {
    if (!ready || !profileReadyRef.current) return
    const serialized = JSON.stringify(profile)
    if (serialized === profileSavedRef.current) return
    const timer = setTimeout(() => {
      profileSavedRef.current = serialized
      void saveBrandProfile(profile).catch(() => undefined)
    }, 600)
    return () => clearTimeout(timer)
  }, [profile, ready])

  // 切页 / 关闭前把还没到防抖时间的档案改动立即落库
  useEffect(() => {
    const flush = () => {
      if (!profileReadyRef.current) return
      const serialized = JSON.stringify(profileRef.current)
      if (serialized === profileSavedRef.current) return
      profileSavedRef.current = serialized
      void saveBrandProfile(profileRef.current).catch(() => undefined)
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [])

  const addDoc = async () => {
    if (!title.trim() && !raw.trim()) return
    setBusy(true)
    try {
      const result = await ingestBrandDoc({
        title: title.trim() || raw.trim().slice(0, 30),
        rawText: raw,
        kind,
      })
      setNotice({
        kind: 'ok',
        text: result.duplicate ? '内容与已有资料完全相同，已跳过' : `已入库：${result.chunks} 个切片`,
      })
      if (!result.duplicate) {
        setTitle('')
        setRaw('')
      }
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: (error as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const removeDoc = async (doc: KnowledgeDoc) => {
    if (!window.confirm(`删除资料「${doc.title}」？对应切片会一并删除。`)) return
    await deleteKnowledgeDoc(doc.id)
    await refresh()
  }

  const saveProfile = async () => {
    setSavingProfile(true)
    try {
      await saveBrandProfile(profile)
      setNotice({ kind: 'ok', text: '品牌档案已保存，生成内容时会作为统一事实注入' })
    } catch (error) {
      setNotice({ kind: 'error', text: (error as Error).message })
    } finally {
      setSavingProfile(false)
    }
  }

  const importText = async (titleText: string, text: string, sourceType: KnowledgeDoc['sourceType'], sourceUrl?: string) => {
    const result = await ingestBrandDoc({ title: titleText, rawText: text, kind, sourceType, sourceUrl })
    setNotice({
      kind: 'ok',
      text: result.duplicate ? '内容与已有资料完全相同，已跳过' : `已入库：${result.chunks} 个切片`,
    })
    await refresh()
  }

  const importFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setImporting(true)
    try {
      for (const file of Array.from(files).slice(0, 10)) {
        try {
          const extracted = await extractFileText(file)
          await importText(extracted.title, extracted.text, 'file')
        } catch (err) {
          setNotice({ kind: 'error', text: `导入失败：${(err as Error).message}` })
        }
      }
    } catch (error) {
      setNotice({ kind: 'error', text: `导入失败：${(error as Error).message}` })
    } finally {
      setImporting(false)
    }
  }

  const importCurrentPage = async () => {
    setImporting(true)
    try {
      const ok = await extractFromActiveTab()
      const current = useConsoleStore.getState().article
      if (!ok || !current) {
        setNotice({ kind: 'error', text: '当前页面没有提取到可用正文，请先打开文章页或改用粘贴' })
        return
      }
      const text = [current.title, current.summary, current.markdown || current.content || current.html || '']
        .filter(Boolean)
        .join('\n\n')
      await importText(current.title || '当前页面', text, 'url', current.source?.url)
    } catch (error) {
      setNotice({ kind: 'error', text: `提取失败：${(error as Error).message}` })
    } finally {
      setImporting(false)
    }
  }

  const organizeProfile = async () => {
    const sourceText = docs.filter(d => d.namespace === 'brand').map(d => d.rawText).join('\n\n').slice(0, 12000)
    if (!sourceText.trim()) {
      setNotice({ kind: 'info', text: '先导入至少一篇品牌资料，再让 AI 整理品牌档案' })
      return
    }
    setOrganizing(true)
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TASK',
        payload: { type: 'brandProfile', sourceText },
      })
      if (!response?.ok) throw new Error(response?.error || 'AI 整理失败')
      const draft = response.data as Partial<BrandProfile>
      const next = { ...profileRef.current, ...draft, updatedAt: Date.now() }
      profileRef.current = next
      profileSavedRef.current = JSON.stringify(next)
      setProfile(next)
      // AI 整理结果立即落库：花算力拿到的档案，切页或刷新都不会丢
      await saveBrandProfile(next).catch(() => undefined)
      setNotice({ kind: 'ok', text: '已生成品牌档案草稿并自动存好，可继续修改，或点「保存品牌档案」' })
    } catch (error) {
      setNotice({ kind: 'error', text: (error as Error).message })
    } finally {
      setOrganizing(false)
    }
  }

  const brandDocs = docs.filter(d => d.namespace === 'brand')
  const generated = docs.filter(d => d.namespace === 'generated')

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="uga-eyebrow">知识库</p>
          <h1 className="uga-page-title mt-1">把品牌资料，变成 AI 写对的内容</h1>
          <p className="uga-page-desc">
            品牌档案 + 原始资料 + 生成内容资产。创作时按你的引用范围检索最相关的片段注入，资料只保存在本机。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="uga-chip">资料 {brandDocs.length} 篇</span>
          <span className="uga-chip">生成资产 {generated.length} 篇</span>
        </div>
      </div>

      <section className="uga-card p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="uga-section-title">
            <span className="uga-icon-tile h-7 w-7 rounded-lg"><BookOpen className="h-3.5 w-3.5" /></span>
            品牌档案
          </h2>
          <div className="flex items-center gap-2">
            <button
              className="uga-btn-secondary px-3 py-1.5 text-xs"
              onClick={() => void organizeProfile()}
              disabled={organizing || brandDocs.length === 0}
              title="用已导入的品牌资料整理档案草稿，确认后保存"
            >
              {organizing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              AI 整理品牌档案
            </button>
            <button className="uga-btn-primary px-3 py-1.5 text-xs" onClick={() => void saveProfile()} disabled={savingProfile}>
              {savingProfile ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              保存品牌档案
            </button>
          </div>
        </div>
        <p className="mb-3 text-[11px] text-muted-foreground">
          每次生成都会优先使用这里的品牌事实，避免 AI 写错产品名、乱编承诺。
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">品牌 / 公司名</span>
            <input className="uga-input" value={profile.brandName} onChange={e => setProfile({ ...profile, brandName: e.target.value })} />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">一句话说明</span>
            <input className="uga-input" value={profile.oneLiner} onChange={e => setProfile({ ...profile, oneLiner: e.target.value })} />
          </label>
          <label className="text-xs sm:col-span-2">
            <span className="mb-1 block text-muted-foreground">产品 / 服务（每行一条：名称：描述）</span>
            <textarea
              className="uga-input min-h-20"
              value={profile.offerings.map(o => `${o.name}：${o.desc}`).join('\n')}
              onChange={e =>
                setProfile({
                  ...profile,
                  offerings: e.target.value
                    .split('\n')
                    .map(line => line.trim())
                    .filter(Boolean)
                    .map(line => {
                      const [name, ...rest] = line.split(/[：:]/)
                      return { name: (name || '').trim(), desc: rest.join('：').trim() }
                    }),
                })
              }
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">目标受众（逗号或换行分隔）</span>
            <textarea className="uga-input min-h-16" value={joinList(profile.audience)} onChange={e => setProfile({ ...profile, audience: splitList(e.target.value) })} />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">差异化优势（逗号或换行分隔）</span>
            <textarea className="uga-input min-h-16" value={joinList(profile.differentiators)} onChange={e => setProfile({ ...profile, differentiators: splitList(e.target.value) })} />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">证据 / 案例（每行一条）</span>
            <textarea
              className="uga-input min-h-16"
              value={profile.proofs.map(p => p.text).join('\n')}
              onChange={e => setProfile({ ...profile, proofs: splitList(e.target.value).map(text => ({ text })) })}
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">禁止说法（每行一条）</span>
            <textarea className="uga-input min-h-16" value={joinList(profile.tabooClaims)} onChange={e => setProfile({ ...profile, tabooClaims: splitList(e.target.value) })} />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">常见问题（每行：问题→回答）</span>
            <textarea
              className="uga-input min-h-16"
              value={profile.faq.map(f => `${f.q}→${f.a}`).join('\n')}
              onChange={e =>
                setProfile({
                  ...profile,
                  faq: e.target.value
                    .split('\n')
                    .map(line => line.trim())
                    .filter(Boolean)
                    .map(line => {
                      const [q, ...rest] = line.split(/→|->/)
                      return { q: (q || '').trim(), a: rest.join('→').trim() }
                    }),
                })
              }
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">行动引导（CTA）</span>
            <input className="uga-input" value={profile.cta} onChange={e => setProfile({ ...profile, cta: e.target.value })} />
          </label>
        </div>
      </section>

      <section className="uga-card p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">导入资料 <span className="font-normal text-muted-foreground">· 已有 {brandDocs.length} 篇 / {docs.filter(d => d.namespace === 'brand').reduce((sum, d) => sum + d.rawText.length, 0)} 字</span></h2>
          <div className="flex items-center gap-1.5">
            <label className="uga-btn-secondary cursor-pointer px-2.5 py-1 text-xs" title="支持 .md / .txt / .html / .docx / .pdf，单文件最多 10MB">
              {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5" />}
              上传文件
              <input
                type="file"
                className="hidden"
                accept=".md,.markdown,.txt,.html,.htm,.docx,.pdf"
                multiple
                onChange={e => {
                  void importFiles(e.target.files).finally(() => {
                    e.target.value = ''
                  })
                }}
              />
            </label>
            <button className="uga-btn-secondary px-2.5 py-1 text-xs" onClick={() => void importCurrentPage()} disabled={importing}>
              <Globe className="h-3.5 w-3.5" />
              当前页面
            </button>
            <button className="uga-btn-ghost px-2 py-1 text-xs" onClick={() => void refresh()} title="刷新">
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
          <div className="space-y-2">
            <select className="uga-input text-xs" value={kind} onChange={e => setKind(e.target.value as BrandDocKind)}>
              {KINDS.map(k => (
                <option key={k.value} value={k.value}>{k.label}</option>
              ))}
            </select>
            <input className="uga-input text-xs" placeholder="资料标题" value={title} onChange={e => setTitle(e.target.value)} />
          </div>
          <textarea
            className="uga-input min-h-28 text-xs"
            placeholder="粘贴企业 / 品牌 / 产品 / 服务 / 案例 / FAQ 原文。支持 Markdown 标题，系统会自动按结构切片。"
            value={raw}
            onChange={e => setRaw(e.target.value)}
          />
        </div>
        <div className="mt-3 flex items-center justify-between">
          <p className="text-[11px] text-muted-foreground">资料只保存在本机浏览器；生成时只把检索到的相关片段发给官方鱼骨API。</p>
          <button className="uga-btn-primary px-3 py-1.5 text-xs" disabled={busy || !raw.trim()} onClick={() => void addDoc()}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            入库并切片
          </button>
        </div>
      </section>

      <section className="uga-card p-5 sm:p-6">
        <h2 className="mb-3 text-sm font-semibold">资料文档（{brandDocs.length}）</h2>
        {!ready ? (
          <p className="py-6 text-center text-xs text-muted-foreground"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></p>
        ) : brandDocs.length === 0 ? (
          <div className="uga-empty py-8">还没有资料。先导入企业介绍、产品说明或客户案例，生成时会自动引用。</div>
        ) : (
          <div className="divide-y">
            {brandDocs.map(doc => (
              <div key={doc.id} className="uga-row px-2 text-xs">
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  {KINDS.find(k => k.value === doc.kind)?.label || doc.kind}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium" title={doc.title}>{doc.title}</span>
                <span className="text-muted-foreground">{doc.rawText.length} 字</span>
                <button className="text-muted-foreground hover:text-red-600" onClick={() => void removeDoc(doc)} title="删除资料">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {generated.length > 0 && (
        <section className="uga-card p-5 sm:p-6">
          <h2 className="mb-2 text-sm font-semibold">生成内容资产（{generated.length}）</h2>
          <p className="text-[11px] text-muted-foreground">
            保存的文章与图文会自动进入这里，仅作为「同类范例」检索，不会当作事实来源注入。
          </p>
          <div className="mt-2 space-y-1 text-xs text-muted-foreground">
            {generated.slice(0, 8).map(doc => (
              <div key={doc.id} className="truncate">· {doc.title}</div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
