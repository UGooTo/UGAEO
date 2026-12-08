import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Save,
  Trash2,
  User,
  X,
} from 'lucide-react'
import { fetchAccount, type CasdoorUser } from '../../lib/casdoor'
import {
  DEFAULT_REDIRECT_URI,
  cacheSession,
  getRedirectUri,
  getSession,
  onAccountChange,
  readCachedSession,
  signIn,
  signOut,
  type AccountSession,
} from '../../lib/oidc'
import {
  clearCredential,
  getAccountApiBase,
  loadLocalCredential,
  maskKey,
  restoreCredentialOnLogin,
  saveCredential,
  setAccountApiBase,
  type StoredCredential,
} from '../../lib/credential-vault'

/**
 * 右上角的账号入口
 *
 * 未登录时是一枚绿色微立体按钮（带扫光，提示"可以点"）；
 * 登录后变成头像 + 下拉菜单。位置在「检测登录态 / 扩展弹窗」之后。
 */
export function UserMenu() {
  const [session, setSession] = useState<AccountSession | null>(null)
  /** Casdoor 的完整资料：昵称/头像在这里，id_token 里的 name 只是登录名 */
  const [account, setAccount] = useState<CasdoorUser | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let alive = true
    // 先用缓存秒开，再用真实会话校正（过期时会尝试续期）
    readCachedSession().then(cached => {
      if (alive && cached) setSession(cached)
    })
    getSession()
      .then(async next => {
        if (!alive) return
        setSession(next)
        await cacheSession(next)
        if (next) {
          await restoreCredentialOnLogin(next)
          fetchAccount().then(user => {
            if (alive && user) setAccount(user)
          })
        }
      })
      .catch(() => {})
    const off = onAccountChange(next => setSession(next))
    return () => {
      alive = false
      off()
    }
  }, [])

  // 个人中心改了昵称/头像后，这里要立刻跟着变（同页面内不会重新挂载）
  useEffect(() => {
    if (!session) return
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes.ugaeoProfileVersion) return
      fetchAccount().then(next => {
        if (next) setAccount(next)
      })
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [session])

  // 点空白处收起下拉
  useEffect(() => {
    if (!menuOpen) return
    const onClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [menuOpen])

  const handleSignIn = async () => {
    setBusy(true)
    setError('')
    try {
      const next = await signIn()
      setSession(next)
      await cacheSession(next)
      await restoreCredentialOnLogin(next)
      setDialogOpen(false)
    } catch (err) {
      const message = (err as Error).message || '登录失败'
      setError(message)
      // 取消不算错误，不打扰
      if (message !== '登录已取消') setDialogOpen(true)
    } finally {
      setBusy(false)
    }
  }

  const handleSignOut = async () => {
    await signOut()
    setSession(null)
    setMenuOpen(false)
    setDialogOpen(false)
  }

  const displayName = account?.displayName || session?.name || session?.email || ''
  const avatarUrl = account?.avatar || session?.picture || ''
  const label = session ? displayName : ''
  const initial = (label || 'U').slice(0, 1).toUpperCase()

  return (
    <div ref={rootRef} className="relative">
      {session ? (
        <button
          className="flex items-center gap-2 rounded-full border bg-card py-1 pl-1 pr-2.5 text-xs shadow-sm transition-colors hover:bg-muted"
          onClick={() => setMenuOpen(open => !open)}
          title={displayName || account?.email || '已登录'}
        >
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
          ) : (
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-b from-emerald-400 to-emerald-600 text-[10px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]">
              {initial}
            </span>
          )}
          <span className="max-w-[110px] truncate">{label}</span>
          <ChevronDown className={`h-3 w-3 text-muted-foreground transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
        </button>
      ) : (
        <button
          className="group relative inline-flex items-center gap-1.5 overflow-hidden rounded-lg border border-emerald-500/50 bg-gradient-to-b from-emerald-400 to-emerald-600 px-3 py-1.5 text-xs font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_4px_12px_-5px_rgba(16,185,129,0.85)] transition-all hover:-translate-y-px hover:from-emerald-400 hover:to-emerald-500 active:translate-y-0 active:shadow-[inset_0_1px_2px_rgba(0,0,0,0.18)]"
          onClick={() => setDialogOpen(true)}
          title="用 UG·AEO 账号登录，AI 凭据自动跟着账号走"
        >
          {/* 扫光：只在悬停时跑一次，不用一直动 */}
          <span className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/35 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
          <LogIn className="h-3.5 w-3.5" />
          登录 / 注册
        </button>
      )}

      {menuOpen && session && (
        <div className="absolute right-0 z-30 mt-1 w-52 overflow-hidden rounded-lg border bg-card p-1 shadow-lg">
          <div className="px-2 py-1.5">
            <p className="truncate text-xs font-medium">{displayName || '已登录'}</p>
            {account?.email && <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">{account.email}</p>}
          </div>
          <div className="my-1 border-t" />
          <button
            className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs hover:bg-muted"
            onClick={() => {
              setMenuOpen(false)
              window.location.hash = '/me'
            }}
          >
            <User className="h-3.5 w-3.5" /> 个人中心
          </button>
          <button
            className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs hover:bg-muted"
            onClick={() => {
              setMenuOpen(false)
              setDialogOpen(true)
            }}
          >
            <KeyRound className="h-3.5 w-3.5" /> AI 凭据 · 鱼骨算力站
          </button>
          <button
            className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs text-red-600 hover:bg-muted dark:text-red-400"
            onClick={() => void handleSignOut()}
          >
            <LogOut className="h-3.5 w-3.5" /> 退出登录
          </button>
        </div>
      )}

      {dialogOpen && (
        <AccountDialog
          session={session}
          account={account}
          busy={busy}
          error={error}
          onClose={() => setDialogOpen(false)}
          onSignIn={() => void handleSignIn()}
          onSignOut={() => void handleSignOut()}
          onClearError={() => setError('')}
        />
      )}
    </div>
  )
}

function AccountDialog({
  session,
  account,
  busy,
  error,
  onClose,
  onSignIn,
  onSignOut,
  onClearError,
}: {
  session: AccountSession | null
  account: CasdoorUser | null
  busy: boolean
  error: string
  onClose: () => void
  onSignIn: () => void
  onSignOut: () => void
  onClearError: () => void
}) {
  const [credential, setCredential] = useState<StoredCredential | null>(null)
  const [input, setInput] = useState('')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [apiBase, setApiBase] = useState('')
  const [copied, setCopied] = useState('')

  const refresh = useCallback(() => {
    void loadLocalCredential().then(value => {
      setCredential(value)
      setEditing(!value?.apiKey)
    })
    void getAccountApiBase().then(setApiBase)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const copy = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(tag)
      setTimeout(() => setCopied(''), 1500)
    } catch {
      setCopied('')
    }
  }

  const handleSave = async () => {
    setSaving(true)
    setMessage('')
    try {
      const result = await saveCredential(input)
      setMessage(
        result.synced
          ? '已保存，并同步到账户服务'
          : '已保存到本机；登录账户服务后会自动跟着账号走',
      )
      setInput('')
      setEditing(false)
      refresh()
    } catch (err) {
      setMessage((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleClear = async () => {
    await clearCredential()
    setMessage('已清除本机保存的 Key')
    setEditing(true)
    refresh()
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/40 p-6 backdrop-blur-sm"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="mt-10 w-full max-w-[520px] rounded-xl border bg-card shadow-2xl">
        <div className="flex items-start justify-between gap-2 border-b px-5 py-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <User className="h-4 w-4 text-emerald-600" />
              {session ? '账户与 AI 凭据' : '登录 UG·AEO 账号'}
            </h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {session ? '凭据跟着账号走，换设备 / 重装不用再粘贴' : '登录一次，AI 配置自动恢复'}
            </p>
          </div>
          <button className="rounded p-1 text-muted-foreground hover:bg-muted" onClick={onClose}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {!session ? (
            <>
              <button
                className="group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-lg border border-emerald-500/50 bg-gradient-to-b from-emerald-400 to-emerald-600 px-4 py-2.5 text-sm font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_6px_16px_-6px_rgba(16,185,129,0.8)] transition-all hover:-translate-y-px active:translate-y-0 disabled:opacity-60"
                onClick={onSignIn}
                disabled={busy}
              >
                <span className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/35 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                {busy ? '正在打开授权窗口…' : '用 UG·AEO 账号登录'}
              </button>

              <p className="text-[11px] leading-relaxed text-muted-foreground">
                将打开 <span className="font-mono">auth.ugooto.cn</span>（鱼骨账户中心）的登录页。
                登录只交换身份，不涉及你的平台 Cookie 与文章内容。
              </p>

              <p className="text-center text-[11px] text-muted-foreground">
                还没有账号？
                <a
                  className="ml-1 font-medium text-primary hover:underline"
                  href="https://auth.ugooto.cn/signup/UGAEO"
                  target="_blank"
                  rel="noreferrer"
                >
                  去注册
                </a>
                <span className="mx-1.5 text-muted-foreground/50">|</span>
                <a
                  className="font-medium text-primary hover:underline"
                  href="https://auth.ugooto.cn"
                  target="_blank"
                  rel="noreferrer"
                >
                  账号中心
                </a>
              </p>

              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="mb-1 text-[10.5px] font-medium">授权回调地址（已配置在 鱼骨账户中心 应用里）</p>
                <div className="flex items-center gap-1.5">
                  <code className="min-w-0 flex-1 truncate rounded bg-background px-1.5 py-1 font-mono text-[10px]">
                    {getRedirectUri() || DEFAULT_REDIRECT_URI}
                  </code>
                  <button
                    className="uga-btn-ghost px-1.5 py-1 text-[10.5px]"
                    onClick={() => void copy(getRedirectUri() || DEFAULT_REDIRECT_URI, 'redirect')}
                  >
                    {copied === 'redirect' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 rounded-lg bg-muted/50 px-3 py-2.5">
                {account?.avatar || session.picture ? (
                  <img
                    src={account?.avatar || session.picture}
                    alt=""
                    className="h-9 w-9 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-b from-emerald-400 to-emerald-600 text-xs font-semibold text-white">
                    {(account?.displayName || session.name || session.email || 'U').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">
                    {account?.displayName || session.name || '已登录'}
                  </p>
                  {account?.email && (
                    <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">{account.email}</p>
                  )}
                </div>
                <button className="uga-btn-ghost px-2 py-1 text-[10.5px]" onClick={onSignOut}>
                  <LogOut className="h-3 w-3" /> 退出
                </button>
              </div>

              <div className="rounded-lg border p-3">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-medium">
                    <KeyRound className="h-3.5 w-3.5 text-emerald-600" /> AI 凭据
                  </h3>
                  {credential?.apiKey && !editing && (
                    <button
                      className="text-[10.5px] text-primary hover:underline"
                      onClick={() => {
                        setEditing(true)
                        setInput('')
                      }}
                    >
                      更换
                    </button>
                  )}
                </div>

                {credential?.apiKey && !editing ? (
                  <>
                    <p className="font-mono text-xs">{maskKey(credential.apiKey)}</p>
                    <p className="mt-1 text-[10.5px] text-muted-foreground">
                      保存于 {new Date(credential.savedAt).toLocaleString('zh-CN')}
                      {credential.syncedAt ? ' · 已同步到账户服务' : ' · 仅本机'}
                    </p>
                    <div className="mt-2 flex gap-1.5">
                      <button className="uga-btn-ghost px-2 py-1 text-[10.5px]" onClick={() => void handleClear()}>
                        <Trash2 className="h-3 w-3" /> 清除
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="mb-1.5 text-[10.5px] text-muted-foreground">
                      UG·AEO 算力平台 <span className="font-mono">api.ugooto-ai.com</span>
                    </p>
                    <input
                      className="uga-input font-mono text-xs"
                      value={input}
                      onChange={e => setInput(e.target.value)}
                      placeholder="粘贴 API Key（只保存一次，之后自动带上）"
                      spellCheck={false}
                    />
                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        className="uga-btn-primary px-2.5 py-1 text-[11px] disabled:opacity-50"
                        onClick={() => void handleSave()}
                        disabled={saving || !input.trim()}
                      >
                        {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                        保存
                      </button>
                      {credential?.apiKey && (
                        <button className="uga-btn-ghost px-2 py-1 text-[10.5px]" onClick={() => setEditing(false)}>
                          取消
                        </button>
                      )}
                      <span className="text-[10px] text-muted-foreground">
                        只存本机与你的账户服务，不会上传到别处
                      </span>
                    </div>
                  </>
                )}
              </div>

              <details className="rounded-lg bg-muted/40 px-3 py-2">
                <summary className="cursor-pointer text-[10.5px] text-muted-foreground">
                  账户服务（可选，用于跨设备同步）
                </summary>
                <div className="mt-2 space-y-1.5">
                  <input
                    className="uga-input text-[11px]"
                    value={apiBase}
                    onChange={e => setApiBase(e.target.value)}
                    placeholder="https://api.example.com（留空则只存本机）"
                    spellCheck={false}
                  />
                  <button
                    className="uga-btn-secondary px-2 py-1 text-[10.5px]"
                    onClick={async () => {
                      await setAccountApiBase(apiBase)
                      setMessage(apiBase.trim() ? '已启用账户服务同步' : '已关闭账户服务同步')
                    }}
                  >
                    保存设置
                  </button>
                </div>
              </details>

              <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                扩展更新或重新加载不会清空本机 Key；换电脑登录同一个账号后，若已接入账户服务会自动取回。
              </p>
            </>
          )}

          {error && (
            <p className="flex items-start gap-1.5 rounded-md bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700 dark:bg-red-950/30 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-3 w-3 flex-shrink-0" />
              {error}
              <button className="ml-auto" onClick={onClearError}>
                <X className="h-3 w-3" />
              </button>
            </p>
          )}
          {message && (
            <p className="rounded-md bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
              {message}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
