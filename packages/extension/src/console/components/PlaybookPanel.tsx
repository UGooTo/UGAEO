import { useCallback, useEffect, useState } from 'react'
import { BookMarked, Loader2, RefreshCw, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react'
import type { PlaybookItem, PolicyVersion } from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import {
  activatePolicy,
  createCandidatePolicyFromItems,
  evaluatePromotion,
  isPlaybookEnabled,
  listPlaybookItems,
  listPolicies,
  resetPlaybook,
  retirePolicy,
  setPlaybookEnabled,
  setPlaybookItemStatus,
} from '../../lib/rsi/service'
import { formatRelative } from '../lib/format'

const STATUS_LABEL: Record<string, string> = { candidate: '候选', active: '已启用', retired: '已停用' }
const STATUS_CLS: Record<string, string> = {
  candidate: 'bg-amber-50 text-amber-700',
  active: 'bg-emerald-50 text-emerald-700',
  retired: 'bg-muted text-muted-foreground',
}

/**
 * 经验库与策略（M6 RSI L3）
 *
 * 周复盘发现只会成为「候选」，不会自动进入生成提示词；
 * 用户可手动启用经验条目、把候选策略晋级/回滚，或整体关闭注入 / 重置。
 */
export function PlaybookPanel() {
  const setNotice = useConsoleStore(s => s.setNotice)
  const [items, setItems] = useState<PlaybookItem[]>([])
  const [policies, setPolicies] = useState<PolicyVersion[]>([])
  const [enabled, setEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')

  const load = useCallback(async () => {
    const [itemList, policyList, on] = await Promise.all([listPlaybookItems(), listPolicies(), isPlaybookEnabled()])
    setItems(itemList)
    setPolicies(policyList)
    setEnabled(on)
    setLoading(false)
  }, [])

  useEffect(() => {
    load().catch(() => setLoading(false))
  }, [load])

  const toggleEnabled = async () => {
    const next = !enabled
    setEnabled(next)
    await setPlaybookEnabled(next)
    setNotice({ kind: 'info', text: next ? '已开启经验库注入（仅 active 条目与策略规则会进入提示词）' : '已关闭经验库注入：生成内容时不再带任何经验与策略' })
  }

  const activate = async (policy: PolicyVersion) => {
    setBusyId(policy.id)
    try {
      const decision = await evaluatePromotion(policy.id)
      if (decision && !decision.promote) {
        const ok = window.confirm(`该策略未达到自动晋级门槛：\n${decision.reasons.join('\n')}\n\n仍要手动启用吗？`)
        if (!ok) return
      }
      await activatePolicy(policy.id)
      setNotice({ kind: 'ok', text: '策略已启用（同范围旧版本自动停用，可随时回滚）' })
      await load()
    } finally {
      setBusyId('')
    }
  }

  const deactivate = async (policy: PolicyVersion) => {
    setBusyId(policy.id)
    try {
      await retirePolicy(policy.id)
      await load()
    } finally {
      setBusyId('')
    }
  }

  const createPolicyFromActive = async () => {
    setBusyId('create')
    try {
      const activeItems = items.filter(item => item.status === 'active')
      if (!activeItems.length) {
        setNotice({ kind: 'info', text: '先在下面启用至少一条经验，再生成策略' })
        return
      }
      const created = await createCandidatePolicyFromItems(activeItems, '由已启用经验手动生成')
      setNotice({ kind: created ? 'ok' : 'info', text: created ? '已生成候选策略，确认后再晋级启用' : '没有可用的经验条目' })
      await load()
    } finally {
      setBusyId('')
    }
  }

  const doReset = async () => {
    if (!window.confirm('重置经验库会清空所有经验条目与策略版本（不影响内容、线索与知识库），确定吗？')) return
    await resetPlaybook()
    setNotice({ kind: 'ok', text: '经验库已重置' })
    await load()
  }

  if (loading) {
    return (
      <p className="py-10 text-center text-xs text-muted-foreground">
        <Loader2 className="mx-auto h-4 w-4 animate-spin" />
      </p>
    )
  }

  return (
    <div className="space-y-4 text-xs">
      <section className="uga-card space-y-2 p-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-medium">
            <BookMarked className="h-4 w-4" /> 经验库与策略（受控自改进）
          </h2>
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
            <input type="checkbox" checked={enabled} onChange={() => void toggleEnabled()} />
            允许注入生成提示词
          </label>
        </div>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          周复盘发现会先成为「候选」；只有你启用的经验（active）与启用的策略规则才会进入生成提示词，候选不会直接生效。
          策略晋级需满足样本量（有效发布 ≥ 10 篇或有效询盘 ≥ 5 条）、提升 ≥ 15% 与护栏（发布成功率 ≥ 80%）要求，不达标可手动启用。
        </p>
        <div className="flex items-center gap-2">
          <button className="uga-btn-secondary px-2.5 py-1.5 text-[11px]" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" /> 刷新
          </button>
          <button className="uga-btn-secondary px-2.5 py-1.5 text-[11px]" disabled={busyId === 'create'} onClick={() => void createPolicyFromActive()}>
            {busyId === 'create' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            用已启用经验生成候选策略
          </button>
          <button className="uga-btn-ghost ml-auto px-2.5 py-1.5 text-[11px]" onClick={() => void doReset()}>
            <Trash2 className="h-3.5 w-3.5" /> 重置经验库
          </button>
        </div>
      </section>

      <section className="uga-card space-y-2 p-4">
        <h3 className="text-sm font-medium">策略版本（{policies.length}）</h3>
        {policies.length === 0 ? (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            还没有策略版本。生成周复盘后，关键发现会自动形成候选经验与候选策略。
          </p>
        ) : (
          policies.map(policy => (
            <div key={policy.id} className="space-y-1.5 rounded-lg border p-3 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-1.5 py-0.5 text-[10px] ${STATUS_CLS[policy.status]}`}>{STATUS_LABEL[policy.status]}</span>
                <span className="text-muted-foreground">{policy.scope === 'global' ? '全局' : policy.scope}</span>
                <span className="text-muted-foreground">{formatRelative(policy.createdAt)}</span>
                <span className="text-muted-foreground">
                  样本 {policy.evidence.sampleSize} · 基线分 {policy.evidence.baselineScore}
                </span>
                {policy.status !== 'active' && (
                  <button
                    className="uga-btn-primary ml-auto px-2 py-1 text-[10.5px]"
                    disabled={busyId === policy.id}
                    onClick={() => void activate(policy)}
                  >
                    {policy.status === 'retired' ? '回滚到此版' : '晋级并启用'}
                  </button>
                )}
                {policy.status === 'active' && (
                  <button
                    className="uga-btn-secondary ml-auto px-2 py-1 text-[10.5px]"
                    disabled={busyId === policy.id}
                    onClick={() => void deactivate(policy)}
                  >
                    停用
                  </button>
                )}
              </div>
              <ul className="space-y-0.5 text-muted-foreground">
                {policy.rules.map((rule, index) => (
                  <li key={index}>· {rule}</li>
                ))}
              </ul>
              {policy.evidence.note && <p className="text-[10px] text-muted-foreground">{policy.evidence.note}</p>}
              {policy.status === 'retired' && (
                <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <RotateCcw className="h-3 w-3" /> 旧版本保留可回滚
                </p>
              )}
            </div>
          ))
        )}
      </section>

      <section className="uga-card space-y-2 p-4">
        <h3 className="text-sm font-medium">经验条目（{items.length}）</h3>
        {items.length === 0 ? (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            暂无经验。生成周复盘后，AI 的关键发现会先进入这里作为候选，由你决定是否启用。
          </p>
        ) : (
          items.map(item => (
            <div key={item.id} className="flex items-start gap-2 rounded-lg border p-2.5 text-[11px]">
              <span className={`flex-shrink-0 rounded px-1.5 py-0.5 text-[10px] ${STATUS_CLS[item.status]}`}>
                {STATUS_LABEL[item.status]}
              </span>
              <div className="min-w-0 flex-1">
                <p className="leading-relaxed">{item.text}</p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {item.kind}
                  {item.platform ? ` · ${item.platform}` : ''} · {formatRelative(item.updatedAt)}
                </p>
              </div>
              <div className="flex flex-shrink-0 gap-1">
                {item.status !== 'active' && (
                  <button
                    className="uga-btn-secondary px-2 py-0.5 text-[10px]"
                    onClick={() => void setPlaybookItemStatus(item.id, 'active').then(load)}
                  >
                    启用
                  </button>
                )}
                {item.status !== 'retired' && (
                  <button
                    className="uga-btn-ghost px-2 py-0.5 text-[10px]"
                    onClick={() => void setPlaybookItemStatus(item.id, 'retired').then(load)}
                  >
                    停用
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  )
}
