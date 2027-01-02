import { useCallback, useEffect, useRef, useState } from 'react'
import { Archive, Download, Loader2, RotateCcw, Upload } from 'lucide-react'
import { PackageError } from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { exportPackageFile, downloadBytes, type ExportOptions } from '../../lib/package/io'
import { applyImport, listBackups, loadPackagePreview, undoImport, type BackupInfo, type ImportPreview } from '../../lib/package/apply'
import { formatRelative } from '../lib/format'
import {
  clearOperationDrafts,
  listOperationDrafts,
  type OperationDraftEntry,
} from '../../lib/operation-drafts'

const STORE_LABEL: Record<string, string> = {
  playbookItems: '经验条目',
  policyVersions: '策略版本',
  knowledgeDocs: '知识资料',
  platformPresets: '平台分组',
  projects: '内容项目',
  publishJobs: '发布任务',
  metricSnapshots: '指标快照',
  leads: '线索',
  reviews: '复盘',
  topicIdeas: '选题',
  viralTemplates: '我的模板',
}

/**
 * 数据与备份（P1）：`.ugaeo` 导出 / 导入 / 导入前快照与撤销
 */
export function BackupPanel() {
  const setNotice = useConsoleStore(s => s.setNotice)
  const [options, setOptions] = useState<ExportOptions>({
    includeKnowledge: true,
    includePresets: true,
    includeProjects: false,
    includeLeads: false,
    includeTopics: true,
  })
  const [exportPassword, setExportPassword] = useState('')
  const [exporting, setExporting] = useState(false)

  const fileRef = useRef<HTMLInputElement | null>(null)
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [importPassword, setImportPassword] = useState('')
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [importError, setImportError] = useState('')
  const [needPassword, setNeedPassword] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [applying, setApplying] = useState(false)
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [drafts, setDrafts] = useState<OperationDraftEntry[]>([])

  const reloadBackups = useCallback(async () => {
    setBackups(await listBackups().catch(() => []))
  }, [])

  const reloadDrafts = useCallback(async () => {
    setDrafts(await listOperationDrafts().catch(() => []))
  }, [])

  useEffect(() => {
    void reloadBackups()
    void reloadDrafts()
  }, [reloadBackups, reloadDrafts])

  const clearDrafts = async () => {
    if (!drafts.length) return
    if (!window.confirm(`清空全部 ${drafts.length} 项操作暂存？\n包括写一半的草稿、选好的内容与已生成的 AI 结果，清空后不可恢复（不影响已保存的内容项目、选题与知识库）。`)) {
      return
    }
    const count = await clearOperationDrafts()
    await reloadDrafts()
    setNotice({ kind: 'ok', text: `已清空 ${count} 项操作暂存` })
  }

  const toggle = (key: keyof ExportOptions) => {
    setOptions(prev => ({ ...prev, [key]: !prev[key] }))
  }

  const doExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const result = await exportPackageFile({ ...options, password: exportPassword.trim() || undefined })
      downloadBytes(result.bytes, result.filename)
      setNotice({
        kind: 'ok',
        text: `已导出 ${result.filename}（${(result.bytes.length / 1024).toFixed(0)} KB，${result.manifest.encrypted ? '已加密' : '未加密'}）`,
      })
    } catch (error) {
      setNotice({ kind: 'error', text: `导出失败：${(error as Error).message}` })
    } finally {
      setExporting(false)
    }
  }

  const parsePackage = async (data: Uint8Array, password?: string) => {
    setParsing(true)
    setImportError('')
    try {
      const result = await loadPackagePreview(data, { password })
      setPreview(result)
      setNeedPassword(false)
    } catch (error) {
      setPreview(null)
      if (error instanceof PackageError && error.code === 'encrypted_required') {
        setNeedPassword(true)
        setImportError('这个包已加密，请输入导出时的口令后再解析')
      } else {
        setNeedPassword(false)
        setImportError((error as Error).message)
      }
    } finally {
      setParsing(false)
    }
  }

  const onPickFile = async (file: File | null) => {
    if (!file) return
    setPreview(null)
    setImportError('')
    setNeedPassword(false)
    setImportPassword('')
    try {
      const data = new Uint8Array(await file.arrayBuffer())
      setBytes(data)
      await parsePackage(data)
    } catch (error) {
      setImportError(`读取文件失败：${(error as Error).message}`)
    }
  }

  const doApply = async () => {
    if (!preview || applying) return
    if (mode === 'replace' && !confirmReplace) {
      setImportError('覆盖模式会清空对应数据，请先勾选下面的确认框')
      return
    }
    setApplying(true)
    setImportError('')
    try {
      const result = await applyImport(preview, { mode })
      const c = result.counts
      const summary = `经验 +${c.playbookItems.added}/~${c.playbookItems.updated}，资料 +${c.knowledgeDocs.added}/~${c.knowledgeDocs.updated}，项目 +${c.projects.added}${c.projects.conflicts ? `（冲突另存 ${c.projects.conflicts}）` : ''}，线索 +${c.leads.added}，选题 +${c.topics.added}`
      setNotice({
        kind: 'ok',
        text: `导入完成：${summary}${result.conflicts.length ? '；冲突项已保留本地并另存导入副本' : ''}。可在下方撤销本次导入。`,
      })
      setPreview(null)
      setBytes(null)
      setImportPassword('')
      setConfirmReplace(false)
      if (fileRef.current) fileRef.current.value = ''
      await reloadBackups()
    } catch (error) {
      setImportError(`导入失败：${(error as Error).message}`)
    } finally {
      setApplying(false)
    }
  }

  const doUndo = async (backupId: string) => {
    if (!window.confirm('撤销这次导入会用导入前快照覆盖相关数据表（导入后新增的内容会被移除），确定吗？')) return
    const ok = await undoImport(backupId)
    setNotice({ kind: ok ? 'ok' : 'error', text: ok ? '已撤销本次导入，数据恢复为导入前状态' : '备份不存在或已失效' })
    await reloadBackups()
  }

  const sectionRow = (label: string, value: { added: number; updated: number; skipped: number; conflicts?: number }) => (
    <div key={label} className="flex items-center justify-between border-b py-1 last:border-0">
      <span>{label}</span>
      <span className="text-muted-foreground">
        新增 {value.added} · 更新 {value.updated} · 跳过 {value.skipped}
        {value.conflicts ? ` · 冲突 ${value.conflicts}` : ''}
      </span>
    </div>
  )

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="uga-card space-y-3 p-5 text-xs">
        <h2 className="flex items-center gap-1.5 text-sm font-medium">
          <Download className="h-4 w-4" /> 导出 `.ugaeo` 备份包
        </h2>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          可迁移经验与策略、品牌资料与品牌档案、平台分组、内容项目与线索。API Key、登录会话、Cookie 与归因令牌永远不会进包。
        </p>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked disabled /> 经验与策略（必选）
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={options.includeKnowledge} onChange={() => toggle('includeKnowledge')} /> 知识库与品牌档案
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={options.includePresets} onChange={() => toggle('includePresets')} /> 平台分组与收纳设置
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={options.includeProjects} onChange={() => toggle('includeProjects')} /> 内容项目（含发布任务与指标快照）
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={options.includeTopics !== false} onChange={() => toggle('includeTopics')} /> 选题库与我的模板
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={options.includeLeads} onChange={() => toggle('includeLeads')} />
            <span>
              线索与复盘
              <span className="block text-[10.5px] text-muted-foreground">包含客户联系方式等隐私信息，请妥善保管导出文件</span>
            </span>
          </label>
        </div>
        <div className="flex items-center gap-2">
          <input
            className="uga-input flex-1 text-xs"
            type="password"
            placeholder="可选：设置导出密码（AES-GCM 加密）"
            value={exportPassword}
            onChange={e => setExportPassword(e.target.value)}
            autoComplete="new-password"
          />
          <button className="uga-btn-primary px-3 py-1.5 text-xs" disabled={exporting} onClick={() => void doExport()}>
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
            导出备份
          </button>
        </div>
      </section>

      <section className="uga-card space-y-3 p-5 text-xs">
        <h2 className="flex items-center gap-1.5 text-sm font-medium">
          <Upload className="h-4 w-4" /> 导入 `.ugaeo` 备份包
        </h2>
        <input
          ref={fileRef}
          type="file"
          accept=".ugaeo"
          className="block w-full text-[11px]"
          onChange={e => void onPickFile(e.target.files?.[0] || null)}
        />
        {needPassword && (
          <div className="flex items-center gap-2">
            <input
              className="uga-input flex-1 text-xs"
              type="password"
              placeholder="输入包口令"
              value={importPassword}
              onChange={e => setImportPassword(e.target.value)}
            />
            <button
              className="uga-btn-secondary px-3 py-1.5 text-[11px]"
              onClick={() => bytes && void parsePackage(bytes, importPassword)}
            >
              解密并预览
            </button>
          </div>
        )}
        {parsing && (
          <p className="text-[11px] text-muted-foreground">
            <Loader2 className="inline h-3.5 w-3.5 animate-spin" /> 正在解析与校验…
          </p>
        )}
        {importError && <p className="rounded-md bg-red-50 px-2 py-1.5 text-[11px] text-red-700">{importError}</p>}

        {preview && (
          <div className="space-y-3">
            <div className="rounded-lg border p-3 text-[11px]">
              <p className="mb-1.5 font-medium">
                导入预览 · 导出于 {formatRelative(preview.manifest.exportedAt)} · 版本 {preview.manifest.appVersion}
                {preview.manifest.encrypted ? ' · 已加密' : ''}
              </p>
              <div className="space-y-1">
                {sectionRow('经验条目', preview.counts.playbookItems)}
                {sectionRow('策略版本', preview.counts.policies)}
                {sectionRow('知识资料', preview.counts.knowledgeDocs)}
                <div className="flex justify-between border-b py-1">
                  <span>品牌档案</span>
                  <span className="text-muted-foreground">
                    {preview.counts.brandProfile === 'add' ? '新增' : preview.counts.brandProfile === 'update' ? '更新' : '跳过'}
                  </span>
                </div>
                {sectionRow('平台分组', preview.counts.presets)}
                {sectionRow('内容项目', preview.counts.projects)}
                {sectionRow('线索与复盘', preview.counts.leads)}
                {sectionRow('选题与模板', preview.counts.topics)}
              </div>
              {preview.conflicts.length > 0 && (
                <div className="mt-2 rounded bg-amber-50 p-2 text-[10.5px] text-amber-800">
                  <p className="font-medium">同 id 冲突（将保留本地，导入副本另存为 …-imported）：</p>
                  {preview.conflicts.slice(0, 6).map(item => (
                    <p key={`${item.kind}-${item.id}`}>· {item.title || item.id}</p>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 text-[11px]">
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={mode === 'merge'} onChange={() => setMode('merge')} /> 合并（推荐）
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} /> 覆盖
              </label>
            </div>
            {mode === 'replace' && (
              <label className="flex items-start gap-2 rounded-md bg-red-50 p-2 text-[11px] text-red-700">
                <input type="checkbox" className="mt-0.5" checked={confirmReplace} onChange={e => setConfirmReplace(e.target.checked)} />
                <span>我确认清空对应数据并替换为包内内容（导入前会自动生成快照，可撤销）</span>
              </label>
            )}
            <button
              className="uga-btn-primary w-full px-3 py-2 text-xs"
              disabled={applying || (mode === 'replace' && !confirmReplace)}
              onClick={() => void doApply()}
            >
              {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              应用导入
            </button>
          </div>
        )}

        <div className="border-t pt-3">
          <h3 className="mb-1.5 text-[11px] font-medium">导入前快照（最近 5 份 / 7 天）</h3>
          {backups.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">还没有导入记录。每次导入前都会自动保存一份可撤销快照。</p>
          ) : (
            backups.map(backup => (
              <div key={backup.id} className="flex items-center gap-2 border-b py-1.5 text-[11px] last:border-0">
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {formatRelative(backup.createdAt)} · {backup.stores.map(store => STORE_LABEL[store] || store).slice(0, 3).join('、')}
                  {backup.stores.length > 3 ? ' 等' : ''}
                </span>
                <button className="uga-btn-ghost px-2 py-0.5 text-[10.5px]" onClick={() => void doUndo(backup.id)}>
                  <RotateCcw className="h-3 w-3" /> 撤销本次导入
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="uga-card space-y-2 p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium">操作暂存（未完成的操作与 AI 结果）</h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
              写一半的草稿、选好的内容、找选题 AI 推荐、文章标题候选 / 大纲、图文卡片编辑、AI 评审与预演结果等都会自动暂存，切页或刷新都不会丢。只有你手动清空或完成保存时才会移除。
            </p>
          </div>
          <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-medium text-primary">
            {drafts.length} 项
          </span>
        </div>
        {drafts.length > 0 && (
          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg border bg-muted/20 p-2 text-[11px] text-muted-foreground">
            {drafts.slice(0, 12).map(item => (
              <li key={item.key} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate" title={item.key}>{item.label}</span>
                <span className="flex-shrink-0 text-[10.5px]">{formatRelative(item.updatedAt)}</span>
              </li>
            ))}
          </ul>
        )}
        <button
          className="uga-btn-secondary px-3 py-1.5 text-[11px]"
          onClick={() => void clearDrafts()}
          disabled={!drafts.length}
        >
          清空操作暂存
        </button>
      </section>
    </div>
  )
}
