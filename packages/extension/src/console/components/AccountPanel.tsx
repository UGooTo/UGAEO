import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Loader2, LogIn, LogOut, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { ACCOUNT_API_ORIGIN } from '../../lib/account/config'
import {
  accountRequest,
  clearSession,
  getStoredSession,
  loginWithAccount,
  logoutAccount,
  saveSession,
  type AccountSession,
} from '../../lib/account/auth'
import { useConsoleStore } from '../lib/store'
import { formatRelative } from '../lib/format'

interface UsageData {
  month: { tokens: number; cost: number; calls: number }
  byTask: Array<{ taskType: string; calls: number; tokens: number; cost: number }>
}

interface SessionInfo {
  id: string
  appId: string
  userAgent?: string | null
  createdAt: string
  expiresAt: string
}

/**
 * UG 通行证面板（M7，设置 → 账号）
 *
 * 本地模式始终可用：登录只是可选项，用于未来多应用通行与跨设备迁移；
 * 内容、知识库、线索仍保存在本机浏览器。
 */
export function AccountPanel() {
  const setNotice = useConsoleStore(s => s.setNotice)
  const [session, setSession] = useState<AccountSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<'login' | 'logout' | 'save' | 'delete' | 'refresh' | ''>('')
  const [usage, setUsage] = useState<UsageData | null>(null)
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  const loadServerData = useCallback(async (current: AccountSession | null) => {
    if (!current) {
      setUsage(null)
      setSessions([])
      return
    }
    const [usageRes, sessionsRes] = await Promise.all([
      accountRequest<UsageData>('/api/me/usage'),
      accountRequest<SessionInfo[]>('/api/me/sessions'),
    ])
    if (usageRes.ok && usageRes.data) setUsage(usageRes.data)
    if (sessionsRes.ok && sessionsRes.data) setSessions(sessionsRes.data)
  }, [])

  useEffect(() => {
    let alive = true
    getStoredSession()
      .then(async current => {
        if (!alive) return
        setSession(current)
        setName(current?.user?.name || '')
        await loadServerData(current)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [loadServerData])

  const login = async () => {
    if (busy) return
    setBusy('login')
    setError('')
    try {
      const next = await loginWithAccount()
      setSession(next)
      setName(next.user.name || '')
      await loadServerData(next)
      setNotice({ kind: 'ok', text: `已登录 ${next.user.email}（本地数据仍在你的浏览器里）` })
    } catch (err) {
      const message = (err as Error).message || '登录失败'
      setError(message)
      setNotice({ kind: 'error', text: `登录失败：${message}` })
    } finally {
      setBusy('')
    }
  }

  const logout = async () => {
    if (busy) return
    setBusy('logout')
    try {
      await logoutAccount()
      setSession(null)
      setUsage(null)
      setSessions([])
      setNotice({ kind: 'info', text: '已退出登录，本地模式继续可用' })
    } finally {
      setBusy('')
    }
  }

  const saveName = async () => {
    if (!session || busy) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError('昵称不能为空')
      return
    }
    setBusy('save')
    setError('')
    try {
      const res = await accountRequest<{ id: string; email: string; name?: string | null }>('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ name: trimmed }),
      })
      if (!res.ok || !res.data) throw new Error(res.error || '保存失败')
      const next: AccountSession = { ...session, user: { ...session.user, name: res.data.name || trimmed } }
      await saveSession(next)
      setSession(next)
      setNotice({ kind: 'ok', text: '昵称已更新' })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  const deleteAccount = async () => {
    if (busy) return
    if (!window.confirm('注销账号会删除服务端的邮箱、Passkey 与登录记录；本地内容、知识库与线索不受影响。确定继续吗？')) return
    setBusy('delete')
    try {
      const res = await accountRequest('/api/me', { method: 'DELETE' })
      if (!res.ok) throw new Error(res.error || '注销失败')
      await clearSession()
      setSession(null)
      setUsage(null)
      setSessions([])
      setNotice({ kind: 'ok', text: '账号已注销' })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  const revokeSession = async (id: string) => {
    const res = await accountRequest(`/api/me/sessions/${id}`, { method: 'DELETE' })
    if (res.ok) {
      setSessions(prev => prev.filter(item => item.id !== id))
      setNotice({ kind: 'info', text: '已下线该设备' })
    }
  }

  if (loading) {
    return (
      <p className="py-10 text-center text-xs text-muted-foreground">
        <Loader2 className="mx-auto h-4 w-4 animate-spin" />
      </p>
    )
  }

  if (!session) {
    return (
      <div className="mx-auto max-w-[640px] space-y-4">
        <section className="uga-card space-y-3 p-6 text-xs">
          <h2 className="flex items-center gap-1.5 text-sm font-medium">
            <ShieldCheck className="h-4 w-4" /> UG 通行证（可选）
          </h2>
          <p className="leading-relaxed text-muted-foreground">
            不登录也能使用全部功能：创作、知识库、发布、增长与算力账本都保存在本机浏览器。
          </p>
          <ul className="list-disc space-y-1 pl-4 leading-relaxed text-muted-foreground">
            <li>登录后可用于未来多应用通行（鱼骨其他应用免重复注册）；</li>
            <li>按账号查看算力用量与设备会话，可随时下线设备或注销账号；</li>
            <li>支持 Passkey 与邮箱验证码，不设密码、不存明文验证码。</li>
          </ul>
          <button className="uga-btn-primary px-4 py-2 text-xs" disabled={busy === 'login'} onClick={() => void login()}>
            {busy === 'login' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogIn className="h-3.5 w-3.5" />}
            登录 / 注册 UG 通行证
          </button>
          {error && <p className="text-[11px] text-red-600">{error}</p>}
          <p className="text-[10.5px] leading-relaxed text-muted-foreground">
            账号服务：{ACCOUNT_API_ORIGIN.replace(/^https?:\/\//, '')}（自研轻账号，仅保存邮箱、昵称、Passkey 公钥与登录会话）。
          </p>
        </section>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[720px] space-y-4 text-xs">
      <section className="uga-card space-y-3 p-5">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{session.user.email}</p>
            <p className="text-[11px] text-muted-foreground">已登录 UG 通行证 · 本地数据仍保存在本机</p>
          </div>
          <button className="uga-btn-secondary px-2.5 py-1.5 text-[11px]" onClick={() => void loadServerData(session)}>
            <RefreshCw className="h-3.5 w-3.5" /> 刷新
          </button>
          <button className="uga-btn-ghost px-2.5 py-1.5 text-[11px]" disabled={busy === 'logout'} onClick={() => void logout()}>
            <LogOut className="h-3.5 w-3.5" /> 退出登录
          </button>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-16 text-muted-foreground">昵称</span>
          <input className="uga-input h-8 flex-1 text-xs" value={name} onChange={e => setName(e.target.value)} placeholder="怎么称呼你" />
          <button className="uga-btn-secondary h-8 px-3 text-[11px]" disabled={busy === 'save'} onClick={() => void saveName()}>
            {busy === 'save' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '保存'}
          </button>
        </div>
        {error && <p className="text-[11px] text-red-600">{error}</p>}
      </section>

      <section className="uga-card space-y-2 p-5">
        <h3 className="text-sm font-medium">账号算力用量</h3>
        {usage ? (
          <>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border bg-muted/20 p-2.5">
                <p className="text-[10.5px] text-muted-foreground">本月 Tokens</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums">{usage.month.tokens.toLocaleString('zh-CN')}</p>
              </div>
              <div className="rounded-lg border bg-muted/20 p-2.5">
                <p className="text-[10.5px] text-muted-foreground">估算费用（元）</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums">¥{usage.month.cost.toFixed(2)}</p>
              </div>
              <div className="rounded-lg border bg-muted/20 p-2.5">
                <p className="text-[10.5px] text-muted-foreground">调用次数</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums">{usage.month.calls}</p>
              </div>
            </div>
            {usage.byTask.length === 0 && (
              <p className="text-[11px] text-muted-foreground">本月还没有服务端记账的 AI 调用；扩展本机账本在「算力账本」里查看。</p>
            )}
          </>
        ) : (
          <p className="text-[11px] text-muted-foreground">暂未取到用量数据（服务端接口不可用时不影响本地使用）。</p>
        )}
      </section>

      <section className="uga-card space-y-2 p-5">
        <h3 className="text-sm font-medium">登录设备（{sessions.length}）</h3>
        {sessions.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">暂无活跃会话。</p>
        ) : (
          sessions.map(item => (
            <div key={item.id} className="flex items-center gap-2 rounded-lg border p-2 text-[11px]">
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">{item.appId === 'web' ? '网页登录' : item.appId}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground" title={item.userAgent || ''}>
                {item.userAgent || '未知设备'} · {formatRelative(new Date(item.createdAt).getTime())}
              </span>
              <button className="uga-btn-ghost px-2 py-0.5 text-[10.5px]" onClick={() => void revokeSession(item.id)}>
                下线
              </button>
            </div>
          ))
        )}
      </section>

      <section className="uga-card flex items-center justify-between p-5">
        <div>
          <h3 className="text-sm font-medium">注销账号</h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            删除服务端账号资料并吊销所有会话；本地内容、知识库、线索与算力账本保留。
          </p>
        </div>
        <button className="uga-btn-ghost px-3 py-1.5 text-[11px] text-red-600" disabled={busy === 'delete'} onClick={() => void deleteAccount()}>
          {busy === 'delete' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
          注销账号
        </button>
      </section>
    </div>
  )
}
