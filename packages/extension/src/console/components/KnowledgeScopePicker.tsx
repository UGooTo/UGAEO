import { useEffect, useMemo, useState } from 'react'
import { BookOpen, ChevronDown, ChevronUp } from 'lucide-react'
import type { KnowledgeDoc, KnowledgeScope } from '@ugaeo/core'
import { getBrandProfile, listKnowledgeDocs } from '../../lib/db/knowledge'

export function defaultKnowledgeScope(): KnowledgeScope {
  return { mode: 'all', includeProfile: true }
}

interface Props {
  value: KnowledgeScope
  onChange: (scope: KnowledgeScope) => void
  disabled?: boolean
}

/**
 * 知识库自定义引用（v5.1）
 *
 * 收起态一行摘要；展开可选「全部资料 / 指定资料 / 不引用」+ 是否带品牌档案。
 * 选「指定资料」时按文档多选，空选视为不引用（与后端 knowledgeScope 语义一致）。
 */
export function KnowledgeScopePicker({ value, onChange, disabled }: Props) {
  const [docs, setDocs] = useState<KnowledgeDoc[]>([])
  const [hasProfile, setHasProfile] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true
    Promise.all([listKnowledgeDocs().catch(() => [] as KnowledgeDoc[]), getBrandProfile().catch(() => null)])
      .then(([list, profile]) => {
        if (!alive) return
        setDocs(list.filter(doc => doc.namespace === 'brand'))
        setHasProfile(Boolean(profile?.brandName || profile?.oneLiner))
      })
      .finally(() => {
        if (alive) setReady(true)
      })
    return () => {
      alive = false
    }
  }, [])

  const includeProfile = value.includeProfile !== false
  const selectedIds = useMemo(() => new Set(value.mode === 'selected' ? value.docIds || [] : []), [value])

  const summary =
    value.mode === 'none' || !ready
      ? '不引用知识库'
      : value.mode === 'selected'
        ? selectedIds.size === 0
          ? '未选择资料（本次不引用）'
          : `引用：${includeProfile && hasProfile ? '品牌档案 + ' : ''}${selectedIds.size} 篇资料`
        : `引用：${includeProfile && hasProfile ? '品牌档案 + ' : ''}全部资料（${docs.length} 篇）`

  const setMode = (mode: KnowledgeScope['mode']) => {
    if (mode === 'none') {
      onChange({ mode: 'none', includeProfile: false })
      return
    }
    if (mode === 'selected') {
      onChange({
        mode: 'selected',
        docIds: value.mode === 'selected' && value.docIds ? value.docIds : docs.map(doc => doc.id),
        includeProfile,
      })
      return
    }
    onChange({ mode: 'all', includeProfile })
  }

  const toggleDoc = (docId: string) => {
    const next = new Set(selectedIds)
    if (next.has(docId)) next.delete(docId)
    else next.add(docId)
    onChange({ mode: 'selected', docIds: [...next], includeProfile })
  }

  const toggleProfile = () => {
    if (value.mode === 'none') return
    onChange({ ...value, includeProfile: !includeProfile })
  }

  return (
    <div className="rounded-lg border bg-background text-xs">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <BookOpen className="h-3.5 w-3.5 flex-shrink-0 text-primary" />
        <span className="font-medium">知识库引用</span>
        <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground" title={summary}>
          {summary}
        </span>
        <button
          type="button"
          className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50"
          onClick={() => setExpanded(prev => !prev)}
          disabled={disabled}
        >
          {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          {expanded ? '收起' : '选择范围'}
        </button>
      </div>

      {expanded && (
        <div className="space-y-2.5 border-t px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', '全部资料'],
                ['selected', '指定资料'],
                ['none', '不引用'],
              ] as Array<[KnowledgeScope['mode'], string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`rounded-md border px-2 py-1 text-[11px] ${
                  value.mode === mode ? 'border-primary/50 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50'
                }`}
                onClick={() => setMode(mode)}
              >
                {label}
              </button>
            ))}
            <label className="ml-auto flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={value.mode !== 'none' && includeProfile}
                disabled={value.mode === 'none' || !hasProfile}
                onChange={toggleProfile}
              />
              带品牌档案
            </label>
          </div>

          {value.mode === 'selected' && (
            <>
              {docs.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">知识库里还没有品牌资料，先到「知识库」导入。</p>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-[10.5px] text-muted-foreground">
                    <button type="button" className="hover:text-foreground" onClick={() => onChange({ mode: 'selected', docIds: docs.map(doc => doc.id), includeProfile })}>
                      全选
                    </button>
                    <button type="button" className="hover:text-foreground" onClick={() => onChange({ mode: 'selected', docIds: [], includeProfile })}>
                      清空
                    </button>
                    <span className="ml-auto">已选 {selectedIds.size}/{docs.length}</span>
                  </div>
                  <ul className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-1.5">
                    {docs.map(doc => (
                      <li key={doc.id}>
                        <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-[11px] hover:bg-muted/50">
                          <input type="checkbox" checked={selectedIds.has(doc.id)} onChange={() => toggleDoc(doc.id)} />
                          <span className="min-w-0 flex-1 truncate">{doc.title || '未命名资料'}</span>
                          <span className="flex-shrink-0 text-[10px] text-muted-foreground">{(doc.rawText || '').length} 字</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}

          <p className="text-[10.5px] leading-relaxed text-muted-foreground">
            生成时只检索所选资料里最相关的少量片段（3–6 段）；「指定资料」一篇都没选等于不引用。
          </p>
        </div>
      )}
    </div>
  )
}
