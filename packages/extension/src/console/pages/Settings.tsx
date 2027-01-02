import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Archive, ArrowUpCircle, BookMarked, BookOpen, Coins, KeyRound, Loader2, Plus, RefreshCw, Save, Trash2, Users } from 'lucide-react'
import { getCatalogEntry, getPlatformIntro, isLocalToolPlatform, platformDisplayOrder } from '@ugaeo/core'
import type { Platform } from '../lib/types'
import { PlatformIcon } from '../../components/platform-icon'
import { useConsoleStore } from '../lib/store'
import {
  getPlatformPrefs,
  listPresets,
  removePreset,
  savePlatformPrefs,
  savePreset,
  type PlatformPrefs,
  type PlatformPreset,
} from '../../lib/db/presets'
import { AIModelSettings } from '../components/AIModelSettings'
import { UsageMeter } from '../components/UsageMeter'
import { PlaybookPanel } from '../components/PlaybookPanel'
import { getAISettings, saveAISettings } from '../../lib/ai-settings'
import { BackupPanel } from '../components/BackupPanel'
import { HotServiceSettings } from '../components/HotServiceSettings'
import { UpdatePanel } from '../components/UpdatePanel'

type Tab = 'platforms' | 'groups' | 'ai' | 'usage' | 'playbook' | 'backup' | 'maintenance' | 'update'

const TABS: Array<{ id: Tab; label: string; icon: typeof Users }> = [
  { id: 'platforms', label: '平台账号', icon: Users },
  { id: 'groups', label: '平台分组', icon: BookOpen },
  { id: 'ai', label: 'AI 设置', icon: KeyRound },
  { id: 'usage', label: '算力账本', icon: Coins },
  { id: 'playbook', label: '经验库', icon: BookMarked },
  { id: 'backup', label: '数据与备份', icon: Archive },
  { id: 'maintenance', label: '平台维护', icon: RefreshCw },
  { id: 'update', label: '版本更新', icon: ArrowUpCircle },
]

const TAB_IDS = TABS.map(item => item.id)

type PlatformStatusKind = 'logged' | 'probe' | 'loggedOut' | 'public'

const PLATFORM_STATUS_META: Record<PlatformStatusKind, { label: string; dot: string; pill: string }> = {
  logged: { label: '已登录', dot: 'bg-emerald-500', pill: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  probe: { label: '待检测', dot: 'bg-amber-400', pill: 'border-amber-200 bg-amber-50 text-amber-700' },
  loggedOut: { label: '未登录', dot: 'bg-slate-400', pill: 'border-border bg-muted text-muted-foreground' },
  public: { label: '无需登录', dot: 'bg-sky-500', pill: 'border-sky-200 bg-sky-50 text-sky-700' },
}

function platformStatusOf(p: Platform): PlatformStatusKind {
  if (p.authMode === 'public') return 'public'
  if (p.isAuthenticated) return 'logged'
  return p.needsProbe ? 'probe' : 'loggedOut'
}

export function SettingsPage() {
  const { platforms, refreshPlatforms, loadingPlatforms, setNotice } = useConsoleStore()
  // 支持 ?tab=ai 直达「AI 设置」：总控台「去配置 AI」与快捷入口「配模型」都跳这里
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const tab: Tab = TAB_IDS.includes(tabParam as Tab) ? (tabParam as Tab) : 'platforms'
  const setTab = (next: Tab) => {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', next)
    setSearchParams(nextParams, { replace: true })
  }
  const [presets, setPresets] = useState<PlatformPreset[]>([])
  const [prefs, setPrefs] = useState<PlatformPrefs>({ id: 'main', hiddenPlatformIds: [] })
  const [ready, setReady] = useState(false)
  const [newName, setNewName] = useState('')
  const [budgetAlert, setBudgetAlert] = useState(0)
  const [budgetSaved, setBudgetSaved] = useState(false)

  const reload = useCallback(async () => {
    const [list, stored] = await Promise.all([listPresets(), getPlatformPrefs()])
    setPresets(list)
    setPrefs(stored)
    setReady(true)
  }, [])

  useEffect(() => {
    reload().catch(() => setReady(true))
    getAISettings()
      .then(settings => setBudgetAlert(settings.monthlyBudgetAlert || 0))
      .catch(() => {})
  }, [reload])

  const saveBudget = async () => {
    const value = Number(budgetAlert)
    const next = Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : 0
    await saveAISettings({ monthlyBudgetAlert: next })
    setBudgetAlert(next)
    setBudgetSaved(true)
    setNotice({ kind: 'ok', text: next > 0 ? `已设置本月提醒线 ¥${next}（仅提醒，不自动停用）` : '已关闭算力预算提醒' })
    setTimeout(() => setBudgetSaved(false), 1500)
  }

  const selectable = platforms.filter(p => !isLocalToolPlatform(p.id))
  // 平台账号列表：热门主流 → 主流资讯/垂直社区 → 行业专属 → 长尾 → 视频平台
  const sortedPlatforms = [...selectable].sort((a, b) => platformDisplayOrder(a.id) - platformDisplayOrder(b.id))
  const statusCounts: Record<PlatformStatusKind, number> = { logged: 0, probe: 0, loggedOut: 0, public: 0 }
  for (const p of sortedPlatforms) statusCounts[platformStatusOf(p)] += 1

  const openPlatformSite = (p: Platform) => {
    const url = p.homepage || getCatalogEntry(p.id)?.siteUrl || ''
    if (!url) return
    chrome.tabs.create({ url }).catch(() => {})
  }

  const toggleHidden = async (id: string) => {
    const hidden = new Set(prefs.hiddenPlatformIds)
    if (hidden.has(id)) hidden.delete(id)
    else hidden.add(id)
    const next = { ...prefs, hiddenPlatformIds: [...hidden] }
    setPrefs(next)
    await savePlatformPrefs(next)
  }

  const updatePreset = async (preset: PlatformPreset, patch: Partial<PlatformPreset>) => {
    const next = { ...preset, ...patch }
    setPresets(prev => prev.map(p => (p.id === preset.id ? next : p)))
    await savePreset(next)
  }

  const addPreset = async () => {
    const name = newName.trim()
    if (!name) return
    const preset: PlatformPreset = {
      id: `user:${Date.now().toString(36)}`,
      name,
      platformIds: [],
      contentTypes: ['article', 'imagetext'],
      order: presets.length,
    }
    await savePreset(preset)
    setNewName('')
    await reload()
    setNotice({ kind: 'ok', text: `已新建分组「${name}」，勾选平台后自动保存` })
  }

  const deletePreset = async (preset: PlatformPreset) => {
    if (preset.builtin) return
    await removePreset(preset.id)
    await reload()
  }

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-5">
      <div>
        <p className="uga-eyebrow">设置</p>
        <h1 className="uga-page-title mt-1">平台、AI 与数据</h1>
        <p className="uga-page-desc">平台登录态、分组、官方鱼骨API、算力账本、经验库、备份与平台维护。</p>
      </div>
      <div className="uga-seg">
        {TABS.map(item => {
          const Icon = item.icon
          const active = tab === item.id
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={active ? 'uga-seg-item-active' : 'uga-seg-item'}
            >
              <Icon className="h-3.5 w-3.5" /> {item.label}
            </button>
          )
        })}
      </div>

      {tab === 'platforms' && (
        <section className="uga-card p-5 sm:p-7">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">平台账号</h2>
                <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-medium text-primary">
                  共 {sortedPlatforms.length} 个平台
                </span>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                在浏览器正常登录各平台后，这里会显示已登录状态；已登录的平台点一下即可进入站点。
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                {(Object.keys(PLATFORM_STATUS_META) as PlatformStatusKind[]).map(kind => {
                  const meta = PLATFORM_STATUS_META[kind]
                  return (
                    <span key={kind} className="inline-flex items-center gap-1.5">
                      <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                      {meta.label}
                      <span className="font-medium tabular-nums text-foreground">{statusCounts[kind]}</span>
                    </span>
                  )
                })}
              </div>
            </div>
            <button className="uga-btn-secondary flex-shrink-0 px-3 py-1.5 text-xs" onClick={() => void refreshPlatforms(true)} disabled={loadingPlatforms}>
              {loadingPlatforms ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              重新检测
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {sortedPlatforms.map(p => {
              const status = platformStatusOf(p)
              const meta = PLATFORM_STATUS_META[status]
              const intro = getPlatformIntro(p.id)
              const clickable = status === 'logged' || status === 'public'
              return (
                <div
                  key={p.id}
                  role={clickable ? 'button' : undefined}
                  tabIndex={clickable ? 0 : undefined}
                  onClick={clickable ? () => openPlatformSite(p) : undefined}
                  onKeyDown={
                    clickable
                      ? event => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            openPlatformSite(p)
                          }
                        }
                      : undefined
                  }
                  title={clickable ? `进入 ${p.name}（已登录状态）` : undefined}
                  className={`flex items-center gap-3 rounded-2xl border bg-card px-4 py-3.5 text-xs transition-all ${
                    clickable
                      ? 'cursor-pointer hover:border-primary/45 hover:bg-accent/30 hover:shadow-[0_10px_24px_-18px_hsl(211_80%_30%_/_0.5)]'
                      : 'hover:border-primary/25'
                  }`}
                >
                  <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl border border-border/70 bg-white/85 shadow-sm">
                    <PlatformIcon platformId={p.id} icon={p.icon} name={p.name} size={24} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-1 gap-y-0.5 leading-snug">
                      <span className="text-[13px] font-medium text-foreground">{p.name}</span>
                      {intro && <span className="text-[10.5px] text-muted-foreground">（{intro}）</span>}
                    </p>
                    {p.error && (
                      <p className="mt-0.5 truncate text-[10px] text-muted-foreground" title={p.error}>
                        {p.error}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-shrink-0 flex-col items-end gap-1.5">
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${meta.pill}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                      {meta.label}
                    </span>
                    {clickable ? (
                      <button
                        type="button"
                        className="text-[11px] font-semibold text-primary hover:underline"
                        onClick={event => {
                          event.stopPropagation()
                          openPlatformSite(p)
                        }}
                      >
                        进入站点
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="text-[11px] font-semibold text-primary hover:underline"
                        onClick={() => openPlatformSite(p)}
                      >
                        去登录
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {tab === 'groups' && (
        <div className="space-y-4">
          <section className="uga-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold">我的平台分组</h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">发布页默认按「推荐组」展示平台，可自由增删成员；内置组可改不可删。</p>
              </div>
              <div className="flex items-center gap-1.5">
                <input className="uga-input w-40 text-xs" placeholder="新分组名称" value={newName} onChange={e => setNewName(e.target.value)} />
                <button className="uga-btn-secondary px-2.5 py-1.5 text-xs" onClick={() => void addPreset()}>
                  <Plus className="h-3.5 w-3.5" /> 新建
                </button>
              </div>
            </div>
            {!ready ? (
              <p className="py-6 text-center text-xs text-muted-foreground"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></p>
            ) : (
              <div className="space-y-3">
                {presets.map(preset => (
                  <div key={preset.id} className="rounded-2xl border bg-muted/15 p-4">
                    <div className="mb-2 flex items-center gap-2 text-xs">
                      <span className="font-medium">{preset.name}</span>
                      {preset.builtin && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">内置</span>}
                      <label className="ml-2 flex items-center gap-1 text-[11px] text-muted-foreground">
                        <input
                          type="radio"
                          name="recommended-preset"
                          checked={prefs.recommendedPresetId === preset.id}
                          onChange={() => {
                            const next = { ...prefs, recommendedPresetId: preset.id }
                            setPrefs(next)
                            void savePlatformPrefs(next)
                          }}
                        />
                        设为默认推荐
                      </label>
                      <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={preset.contentTypes.includes('imagetext') && preset.contentTypes.includes('article')}
                          onChange={e =>
                            void updatePreset(preset, {
                              contentTypes: e.target.checked ? ['article', 'imagetext'] : preset.contentTypes.includes('imagetext') ? ['imagetext'] : ['article'],
                            })
                          }
                        />
                        长文 + 图文
                      </label>
                      {!preset.builtin && (
                        <button className="ml-auto text-muted-foreground hover:text-red-600" onClick={() => void deletePreset(preset)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectable.map(p => {
                        const active = preset.platformIds.includes(p.id)
                        return (
                          <button
                            key={p.id}
                            className={`rounded-md border px-2 py-0.5 text-[11px] ${active ? 'border-primary/50 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50'}`}
                            onClick={() =>
                              void updatePreset(preset, {
                                platformIds: active ? preset.platformIds.filter(id => id !== p.id) : [...preset.platformIds, p.id],
                              })
                            }
                          >
                            {p.name}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="uga-card p-5">
            <h2 className="mb-1 text-base font-semibold">收纳平台（不在推荐区展示）</h2>
            <p className="mb-3 text-[11px] text-muted-foreground">取消勾选即收纳；发布时仍可在「更多平台」里找到。</p>
            <div className="flex flex-wrap gap-1.5">
              {selectable.map(p => {
                const hidden = prefs.hiddenPlatformIds.includes(p.id)
                return (
                  <label
                    key={p.id}
                    className={`flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${hidden ? 'bg-muted text-muted-foreground' : ''}`}
                  >
                    <input type="checkbox" checked={!hidden} onChange={() => void toggleHidden(p.id)} />
                    {p.name}
                  </label>
                )
              })}
            </div>
          </section>
        </div>
      )}

      {tab === 'ai' && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
          <section className="uga-card p-5">
            <h2 className="mb-3 text-base font-semibold">官方鱼骨API</h2>
            <AIModelSettings />
          </section>
          <section className="uga-card p-5 text-xs leading-relaxed text-muted-foreground">
            <h2 className="mb-2 text-base font-semibold text-foreground">算力说明</h2>
            <p>所有 AI 请求固定走官方鱼骨API，只保存你自己的 API Key 在本机浏览器。</p>
            <p className="mt-2">知识库检索只会把相关的少量资料片段发给模型；没有资料时不注入、不产生额外费用。向量检索接口不可用时自动退回本地 BM25。</p>
            <p className="mt-2">详细的本月算力账本与预算提醒将在后续更新中显示在这里。</p>
          </section>
        </div>
      )}

      {tab === 'usage' && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section className="uga-card p-5">
            <UsageMeter showOfficial />
          </section>
          <section className="uga-card space-y-3 p-5 text-xs">
            <h2 className="text-base font-semibold">算力预算提醒</h2>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              本月估算费用达到提醒线时，在设置页与工作台显示提醒。只提醒，不会自动停止你的创作与发布。
            </p>
            <div className="flex items-center gap-2">
              <input
                className="uga-input w-28 text-xs"
                type="number"
                min={0}
                step={1}
                placeholder="例如 50"
                value={budgetAlert || ''}
                onChange={e => setBudgetAlert(Number(e.target.value) || 0)}
              />
              <span className="text-[11px] text-muted-foreground">元 / 月</span>
              <button className="uga-btn-secondary px-3 py-1.5 text-[11px]" onClick={() => void saveBudget()}>
                {budgetSaved ? '已保存' : '保存提醒线'}
              </button>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground">省钱机制（自动生效）</p>
              <p className="mt-1">· 按任务轻重自动选模型：标题/摘要/标签用轻模型，长文与周复盘用大模型；</p>
              <p>· 知识库只注入相关片段（≤1400 token），没有资料不注入；</p>
              <p>· 周复盘数据没变时走缓存，不重复调用 AI；</p>
              <p>· 平台适配版本主稿没变就复用，不重复生成；</p>
              <p>· 指标采集、归因、聚合全部为纯函数，不消耗算力。</p>
            </div>
          </section>
        </div>
      )}

      {tab === 'playbook' && <PlaybookPanel />}

      {tab === 'backup' && <BackupPanel />}

      {tab === 'maintenance' && (
        <section className="uga-card p-5">
          <h2 className="uga-section-title mb-2"><span className="uga-icon-tile h-7 w-7 rounded-lg"><Save className="h-3.5 w-3.5" /></span> 平台维护</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            登录态与发布能力由适配器自动检测；发布失败时结果里会直接写出停在哪一页。热榜服务地址也在本页配置。
          </p>
          <HotServiceSettings />
        </section>
      )}

      {tab === 'update' && <UpdatePanel />}
    </div>
  )
}
