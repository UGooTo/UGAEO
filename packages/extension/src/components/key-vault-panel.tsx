/**
 * 密钥保险箱面板（控制台 AI 设置与扩展弹窗设置共用）
 *
 * 解决「重装 / 升级后要重新填一遍 API Key」：把 Key 用用户口令加密后的密文存进
 * Chrome 同步；重装、换电脑后输入口令即可恢复。口令不落盘、不上传。
 */
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { AlertCircle, CheckCircle2, Download, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, Upload } from 'lucide-react'
import { saveAISettings } from '../lib/ai-settings'
import {
  VAULT_MIN_PASSPHRASE,
  VAULT_STORAGE_KEY,
  createVault,
  getVaultStatus,
  importVaultEnvelope,
  maskVaultKey,
  readVaultEnvelope,
  removeVault,
  restoreVaultKey,
  serializeVaultFile,
  unlockVault,
  type VaultStatus,
} from '../lib/key-vault'

interface Props {
  /** 当前输入框里的 API Key（未保存也可以，开启保险箱时会先保存） */
  apiKey?: string
  /** 覆盖布局样式（一般不用传） */
  className?: string
}

const EMPTY_STATUS: VaultStatus = { exists: false, unlocked: false, preview: '', updatedAt: 0 }

export function KeyVaultPanel({ apiKey = '', className = '' }: Props) {
  const [status, setStatus] = useState<VaultStatus>(EMPTY_STATUS)
  const [loaded, setLoaded] = useState(false)
  const [mode, setMode] = useState<'idle' | 'create' | 'unlock'>('idle')
  const [passphrase, setPassphrase] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const reload = useCallback(async () => {
    try {
      const next = await getVaultStatus()
      setStatus(next)
      return next
    } catch {
      return null
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void reload()
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'sync' && changes[VAULT_STORAGE_KEY]) void reload()
    }
    const listener = chrome.storage?.onChanged
    listener?.addListener(onChanged)
    return () => listener?.removeListener(onChanged)
  }, [reload])

  const resetForm = () => {
    setPassphrase('')
    setConfirm('')
    setMode('idle')
  }

  const handleCreate = async () => {
    if (busy) return
    const key = apiKey.trim()
    if (!key) {
      setMessage({ kind: 'error', text: '先在上方填好可用的 API Key，再开启保险箱' })
      return
    }
    if (passphrase.length < VAULT_MIN_PASSPHRASE) {
      setMessage({ kind: 'error', text: `口令至少 ${VAULT_MIN_PASSPHRASE} 位` })
      return
    }
    if (passphrase !== confirm) {
      setMessage({ kind: 'error', text: '两次输入的口令不一致' })
      return
    }
    setBusy(true)
    setMessage(null)
    const result = await createVault(key, passphrase)
    setBusy(false)
    if (!result.ok) {
      setMessage({ kind: 'error', text: result.error })
      return
    }
    resetForm()
    await reload()
    setMessage({ kind: 'ok', text: '保险箱已开启：密文随 Chrome 同步，重装或换电脑后输入口令即可恢复' })
  }

  const handleUnlock = async () => {
    if (busy) return
    if (!passphrase) {
      setMessage({ kind: 'error', text: '请输入保险箱口令' })
      return
    }
    setBusy(true)
    setMessage(null)
    const result = await unlockVault(passphrase)
    if (!result.ok) {
      setBusy(false)
      setMessage({ kind: 'error', text: result.error })
      return
    }
    await saveAISettings({ apiKey: result.apiKey, enabled: true })
    setBusy(false)
    resetForm()
    await reload()
    setMessage({ kind: 'ok', text: `已恢复 API Key（${maskVaultKey(result.apiKey)}），AI 能力可直接使用` })
  }

  const handleRestore = async () => {
    if (busy) return
    setBusy(true)
    setMessage(null)
    const result = await restoreVaultKey()
    if (!result.ok) {
      setBusy(false)
      setMessage({ kind: 'error', text: result.error })
      return
    }
    await saveAISettings({ apiKey: result.apiKey, enabled: true })
    setBusy(false)
    await reload()
    setMessage({ kind: 'ok', text: `已恢复 API Key（${maskVaultKey(result.apiKey)}）` })
  }

  const handleExport = async () => {
    const envelope = await readVaultEnvelope()
    if (!envelope) {
      setMessage({ kind: 'error', text: '还没有可导出的保险箱' })
      return
    }
    const blob = new Blob([serializeVaultFile(envelope)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'ugaeo-key-vault.json'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1500)
    setMessage({ kind: 'ok', text: '备份文件已下载：里面只有口令加密后的密文，没有口令解不开' })
  }

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const result = await importVaultEnvelope(text)
      if (!result.ok) {
        setMessage({ kind: 'error', text: result.error })
        return
      }
      await reload()
      setPassphrase('')
      setMode('unlock')
      setMessage({ kind: 'info', text: `已导入备份（${result.envelope.preview}），输入当时设置的口令即可解锁` })
    } catch (error) {
      setMessage({ kind: 'error', text: `读取文件失败：${(error as Error).message}` })
    }
  }

  const handleRemove = async () => {
    if (!confirmRemove) {
      setConfirmRemove(true)
      return
    }
    await removeVault()
    setConfirmRemove(false)
    resetForm()
    await reload()
    setMessage({ kind: 'ok', text: '已关闭保险箱；本机已保存的 API Key 不受影响' })
  }

  const inputClass =
    'w-full rounded border border-border bg-background px-2 py-1.5 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-primary'
  const primaryClass =
    'inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40'
  const secondaryClass =
    'inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 text-[11px] text-foreground hover:bg-muted disabled:opacity-40'

  return (
    <div className={`rounded-lg border border-border bg-muted/30 p-3 text-xs ${className}`}>
      <div className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
            密钥保险箱
            {loaded && status.exists && !status.unlocked && (
              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">已锁定</span>
            )}
            {loaded && status.exists && status.unlocked && (
              <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">已开启</span>
            )}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            {!status.exists
              ? '开启后先用你的口令加密，再把密文存进 Chrome 同步：重装扩展、换电脑后输一次口令就能恢复 API Key，不用再去平台复制。口令不上传、不保存。'
              : status.unlocked
                ? `已为 ${status.preview} 建立保险箱：重装、换电脑后输入口令即可恢复。`
                : `检测到保险箱（${status.preview}）：输入口令即可恢复 API Key。`}
          </p>
        </div>
      </div>

      {/* 未开启 */}
      {loaded && !status.exists && mode === 'idle' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={primaryClass}
            disabled={!apiKey.trim()}
            onClick={() => {
              setMessage(null)
              setMode('create')
            }}
          >
            <KeyRound className="h-3 w-3" />
            开启保险箱
          </button>
          <button type="button" className="text-[11px] text-primary hover:underline" onClick={() => fileRef.current?.click()}>
            <Upload className="mr-0.5 inline h-3 w-3" />
            有备份文件？导入
          </button>
          {!apiKey.trim() && <span className="text-[10px] text-muted-foreground">先填好 API Key 才能开启</span>}
        </div>
      )}

      {/* 已开启 */}
      {loaded && status.exists && mode === 'idle' && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {status.unlocked && !apiKey.trim() && (
            <button type="button" className={primaryClass} disabled={busy} onClick={() => void handleRestore()}>
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <KeyRound className="h-3 w-3" />}
              恢复上次的 Key
            </button>
          )}
          {!status.unlocked && (
            <button
              type="button"
              className={primaryClass}
              onClick={() => {
                setMessage(null)
                setMode('unlock')
              }}
            >
              解锁恢复
            </button>
          )}
          <button type="button" className={secondaryClass} onClick={() => void handleExport()}>
            <Download className="h-3 w-3" />
            导出备份
          </button>
          <button
            type="button"
            className={secondaryClass}
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="h-3 w-3" />
            导入备份
          </button>
          <button
            type="button"
            className={`${secondaryClass} ${confirmRemove ? 'border-rose-300 text-rose-600' : ''}`}
            onClick={() => void handleRemove()}
          >
            {confirmRemove ? '再点一次确认关闭' : '关闭保险箱'}
          </button>
          {confirmRemove && (
            <button
              type="button"
              className="text-[11px] text-muted-foreground hover:text-foreground"
              onClick={() => setConfirmRemove(false)}
            >
              取消
            </button>
          )}
        </div>
      )}

      {/* 创建表单 */}
      {mode === 'create' && (
        <div className="mt-2 space-y-1.5">
          <div className="relative">
            <input
              type={showPass ? 'text' : 'password'}
              value={passphrase}
              onChange={e => setPassphrase(e.target.value)}
              placeholder={`设置保险箱口令（至少 ${VAULT_MIN_PASSPHRASE} 位，建议字母+数字）`}
              autoComplete="new-password"
              className={`${inputClass} pr-8`}
            />
            <button
              type="button"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => setShowPass(v => !v)}
              title={showPass ? '隐藏口令' : '显示口令'}
            >
              {showPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
          <input
            type={showPass ? 'text' : 'password'}
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
            placeholder="再输一次口令"
            autoComplete="new-password"
            className={inputClass}
          />
          <div className="flex items-center gap-1.5">
            <button type="button" className={primaryClass} disabled={busy} onClick={() => void handleCreate()}>
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />}
              {busy ? '加密中…' : '创建保险箱'}
            </button>
            <button type="button" className={secondaryClass} disabled={busy} onClick={() => { resetForm(); setMessage(null) }}>
              取消
            </button>
          </div>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            口令只用来加解密，不上传也不保存；忘记口令就只能重新填一次 API Key。云端只会有密文。
          </p>
        </div>
      )}

      {/* 解锁表单 */}
      {mode === 'unlock' && (
        <div className="mt-2 space-y-1.5">
          <div className="relative">
            <input
              type={showPass ? 'text' : 'password'}
              value={passphrase}
              onChange={e => setPassphrase(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') void handleUnlock()
              }}
              placeholder="输入保险箱口令"
              autoComplete="current-password"
              className={`${inputClass} pr-8`}
            />
            <button
              type="button"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => setShowPass(v => !v)}
              title={showPass ? '隐藏口令' : '显示口令'}
            >
              {showPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" className={primaryClass} disabled={busy} onClick={() => void handleUnlock()}>
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <KeyRound className="h-3 w-3" />}
              {busy ? '解锁中…' : '解锁并恢复 Key'}
            </button>
            <button type="button" className={secondaryClass} disabled={busy} onClick={() => { resetForm(); setMessage(null) }}>
              取消
            </button>
          </div>
        </div>
      )}

      {message && (
        <p
          className={`mt-2 flex items-start gap-1 rounded-md px-2 py-1.5 text-[11px] leading-relaxed ${
            message.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-700'
              : message.kind === 'error'
                ? 'bg-rose-50 text-rose-700'
                : 'bg-sky-50 text-sky-700'
          }`}
        >
          {message.kind === 'error' ? (
            <AlertCircle className="mt-0.5 h-3 w-3 flex-shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-3 w-3 flex-shrink-0" />
          )}
          <span className="min-w-0 flex-1">{message.text}</span>
        </p>
      )}

      <input
        ref={fileRef}
        type="file"
        accept=".json,.ugkey,application/json"
        className="hidden"
        onChange={e => void handleImportFile(e)}
      />
    </div>
  )
}
