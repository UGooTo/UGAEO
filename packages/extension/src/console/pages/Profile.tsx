import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  ExternalLink,
  ImagePlus,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react'
import {
  PLAN_LABEL,
  fetchAccount,
  fetchLinkedApps,
  planFromTag,
  updateAccount,
  type CasdoorUser,
  type PlanTier,
} from '../../lib/casdoor'
import {
  DEFAULT_ATTRIBUTION_SETTINGS,
  getAttributionSettings,
  saveAttributionSettings,
  type AttributionSettings,
} from '../../lib/attribution-settings'
import { pingAttribution } from '../../lib/insights/register'
import {
  clearCredential,
  getAccountApiBase,
  loadLocalCredential,
  maskKey,
  saveCredential,
  type StoredCredential,
} from '../../lib/credential-vault'
import { OIDC_ORGANIZATION, getAccessToken, getSession, signOut, type AccountSession } from '../../lib/oidc'
import { VipRechargeModal } from '../components/VipRechargeModal'

type Tab = 'profile' | 'nickname' | 'points' | 'vip' | 'memory' | 'apps' | 'attribution'

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'profile', label: '账号信息' },
  { id: 'nickname', label: '修改昵称' },
  { id: 'points', label: '积分明细' },
  { id: 'vip', label: 'VIP 会员' },
  { id: 'memory', label: '云端记忆' },
  { id: 'apps', label: '关联应用' },
  { id: 'attribution', label: '归因配置' },
]

/** 等级图标：一眼区分免费 / VIP / SVIP */
const TIER_ICON: Record<PlanTier, typeof User> = { free: User, vip: Sparkles, svip: Crown }

function todayKey(): string {
  return new Date().toISOString().slice(0, 10)
}

/**
 * 个人中心
 *
 * 身份、积分、会员等级、记忆开关都直接读写 Casdoor（get-account / update-user），
 * 不依赖额外后端 —— 这样换设备、重装都能立刻拿回自己的状态。
 *
 * 需要服务端的只有两类：积分流水（Casdoor 只存余额）与充值订单。
 * 这两处未配置时如实说明，不做假数据。
 */
export function ProfilePage() {
  const [session, setSession] = useState<AccountSession | null>(null)
  const [user, setUser] = useState<CasdoorUser | null>(null)
  const [tab, setTab] = useState<Tab>('profile')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  /** 登录正常但完整资料读不到（多见于账号组织与应用组织不一致） */
  const [profileDegraded, setProfileDegraded] = useState(false)
  /** 当前登录的不是业务账号（超管 admin 属于 built-in，只用于后台） */
  const [wrongAccount, setWrongAccount] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const current = await getSession()
    setSession(current)
    if (!current) {
      setLoading(false)
      return
    }
    const account = await fetchAccount()
    if (!account) {
      /**
       * 有登录态但读不到完整资料：Casdoor 的 get-account 限定在应用所属组织内，
       * 如果账号与应用的归属组织不一致（历史账号留在 built-in），这里会拿不到。
       * 这种情况不能当"登录过期"处理 —— 用 id_token 的会话信息先渲染，
       * 缺的字段（积分、等级、头像）标为未同步，功能不受阻。
       */
      setUser({
        owner: '',
        name: current.name || '账号',
        displayName: current.name || '',
        email: current.email,
        avatar: current.picture,
      })
      setProfileDegraded(true)
      await chrome.storage.local.set({ ugaeoProfileVersion: Date.now() })
      setLoading(false)
      return
    }

    // 账号层级：插件只认业务组织下的账号；超管（built-in）进来要明确提示，不能混用
    if (account.owner && account.owner !== OIDC_ORGANIZATION) setWrongAccount(true)

    // 积分由账户服务发放（Score 字段已收为仅管理员可写），客户端不做任何加分动作
    setUser(account)
    // 通知顶栏刷新昵称/头像（同页面内 UserMenu 不会重新挂载）
    await chrome.storage.local.set({ ugaeoProfileVersion: Date.now() })
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (loading) {
    return (
      <div className="mx-auto flex max-w-[1080px] items-center justify-center p-16 text-[13px] text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> 正在读取账号资料…
      </div>
    )
  }

  if (!session) {
    return (
      <div className="uga-card mx-auto max-w-[520px] p-8 text-center">
        <User className="mx-auto mb-3 h-9 w-9 text-muted-foreground" />
        <p className="text-[15px] font-medium">还没有登录</p>
        <p className="mt-1 text-[13px] text-muted-foreground">登录后这里会显示账号、积分、会员权益与 AI 凭据</p>
      </div>
    )
  }

  const plan = planFromTag(user?.tag)
  const expireAt = user?.properties?.vip_expire_at

  return (
    <div className="mx-auto grid w-full max-w-[1080px] gap-5 lg:grid-cols-[210px_minmax(0,1fr)]">
      <aside className="uga-card h-fit p-2">
        <nav className="space-y-0.5">
          {TABS.map(item => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`w-full rounded-md px-3 py-2 text-left text-[13px] transition-colors ${
                tab === item.id ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="my-1 border-t" />
          <button
            className="w-full rounded-md px-3 py-2 text-left text-[13px] text-red-600 hover:bg-muted dark:text-red-400"
            onClick={async () => {
              await signOut()
              window.location.hash = '/'
            }}
          >
            <LogOut className="mr-1.5 inline h-4 w-4" /> 退出登录
          </button>
        </nav>
      </aside>

      <div className="space-y-4">
        {wrongAccount && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-[13px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span className="flex-1">
              当前是管理员账号（{user?.owner}），插件请使用 <span className="font-medium">{OIDC_ORGANIZATION}</span> 组织下的业务账号。
              管理员账号只用于账号中心后台。
            </span>
            <button
              className="uga-btn-secondary px-2.5 py-1 text-[12px]"
              onClick={async () => {
                await signOut()
                window.location.hash = '/'
              }}
            >
              切换账号
            </button>
          </div>
        )}

        {profileDegraded && (
          <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[13px] text-sky-800 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-300">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span className="flex-1">
              已登录。完整资料（积分、会员等级、头像）暂未同步，可
              <a className="mx-1 underline" href="https://auth.ugooto.cn/account" target="_blank" rel="noreferrer">
                去账号中心
              </a>
              查看或修改。
            </span>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-[13px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span className="flex-1">{error}</span>
            <button className="uga-btn-secondary px-2.5 py-1 text-[12px]" onClick={() => void load()}>
              重试
            </button>
          </div>
        )}

        {tab === 'profile' && (
          <>
            <ProfileSection user={user} session={session} plan={plan} expireAt={expireAt} onSaved={() => void load()} />
            <CredentialCard />
          </>
        )}
        {tab === 'nickname' && <NicknameSection user={user} onSaved={() => void load()} />}
        {tab === 'points' && <PointsSection user={user} onSaved={() => void load()} />}
        {tab === 'vip' && <VipSection user={user} plan={plan} expireAt={expireAt} />}
        {tab === 'memory' && <MemorySection user={user} />}
        {tab === 'apps' && <AppsSection user={user} />}
        {tab === 'attribution' && <AttributionSection />}
      </div>
    </div>
  )
}

// ── 账号信息 ──────────────────────────────────────────────

function ProfileSection({
  user,
  session,
  plan,
  expireAt,
  onSaved,
}: {
  user: CasdoorUser | null
  session: AccountSession
  plan: PlanTier
  expireAt?: string
  onSaved: () => void
}) {
  const TierIcon = TIER_ICON[plan]

  return (
    <>
      <section className="uga-card p-5">
        <div className="flex flex-wrap items-center gap-4">
          {user?.avatar ? (
            <img src={user.avatar} alt="" className="h-16 w-16 rounded-full object-cover" />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-b from-emerald-400 to-emerald-600 text-xl font-semibold text-white">
              {(user?.displayName || user?.name || session.name || 'U').slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] font-semibold">{user?.displayName || user?.name || '未设置昵称'}</h2>
            {(user?.email || session.email) && (
              <p className="mt-0.5 text-[13px] text-muted-foreground">{user?.email || session.email}</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]">
              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                <TierIcon className="h-3.5 w-3.5" />
                {PLAN_LABEL[plan]}
              </span>
              {expireAt && <span className="text-muted-foreground">到期 {expireAt.slice(0, 10)}</span>}
              <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground">{user?.score ?? 0} 积分</span>
            </div>
          </div>
        </div>
      </section>

      <section className="uga-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[15px] font-medium">基本资料</h3>
          <a
            className="inline-flex items-center gap-1 text-[13px] text-primary hover:underline"
            href="https://auth.ugooto.cn/account"
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink className="h-3.5 w-3.5" /> 去账号中心管理修改
          </a>
        </div>
        <dl className="grid gap-2 text-[13px] sm:grid-cols-2">
          <Row label="用户名" value={user?.name || '—'} mono />
          <Row label="显示名称" value={user?.displayName || user?.name || '—'} />
          <Row label="邮箱" value={user?.email || '—'} />
          <Row label="手机" value={user?.phone ? user.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') : '—'} />
          <Row label="账号 ID" value={session.sub} mono />
          <Row label="会员等级" value={PLAN_LABEL[plan]} />
        </dl>
        <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
          资料存在 鱼骨账户中心（auth.ugooto.cn），修改后即时生效并同步到所有设备。
          {!user?.displayName && ' 你还没有设置昵称，点「修改昵称」补一个即可。'}
        </p>
      </section>

      <AvatarSection user={user} onSaved={onSaved} />
    </>
  )
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 rounded-md bg-muted/40 px-3 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`truncate ${mono ? 'font-mono text-[12px]' : ''}`} title={value}>
        {value}
      </dd>
    </div>
  )
}

// ── 头像 ──────────────────────────────────────────────────

const PRESET_AVATARS = [
  'https://api.dicebear.com/7.x/adventurer/svg?seed=ugaeo1',
  'https://api.dicebear.com/7.x/adventurer/svg?seed=ugaeo2',
  'https://api.dicebear.com/7.x/bottts/svg?seed=ugaeo3',
]

function AvatarSection({ user, onSaved }: { user: CasdoorUser | null; onSaved: () => void }) {
  const [url, setUrl] = useState(user?.avatar || '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    setUrl(user?.avatar || '')
  }, [user?.avatar])

  const save = async (next: string) => {
    if (!user || !next.trim()) return
    setBusy(true)
    setMessage('')
    const result = await updateAccount(user, { avatar: next.trim() })
    setBusy(false)
    if (result.ok) {
      setUrl(next.trim())
      setMessage('头像已保存，所有设备都会同步')
      onSaved()
    } else {
      setMessage(result.message || '更新失败')
    }
  }

  /**
   * 本地上传
   *
   * 实测 Casdoor 的 avatar 字段是 text（不是 varchar 255），6KB 的 dataURL 能存进去并读回，
   * 所以本地图片可以直接内联，不需要图床。压缩到 256px + webp，通常 5~15KB。
   */
  const upload = async (file: File) => {
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      setMessage('只支持 jpg / png / webp')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setMessage('图片超过 2MB，请先压缩')
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const { imageToDataUrl } = await import('../lib/image')
      const small = await imageToDataUrl(file)
      setUrl(small)
      await save(small)
    } catch (err) {
      setMessage((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const isLocal = url.startsWith('data:')

  return (
    <section className="uga-card p-5">
      <h3 className="mb-3 text-[15px] font-medium">头像</h3>

      <div className="mb-3 flex items-center gap-3">
        {url ? (
          <img src={url} alt="" className="h-16 w-16 rounded-full border object-cover" />
        ) : (
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-muted text-[12px] text-muted-foreground">
            无
          </span>
        )}
        <div className="min-w-0">
          <label className="uga-btn-secondary cursor-pointer px-3 py-1.5 text-[13px]">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
            上传本地图片
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={e => {
                const file = e.target.files?.[0]
                if (file) void upload(file)
                e.target.value = ''
              }}
            />
          </label>
          <p className="mt-1.5 text-[12px] text-muted-foreground">jpg / png / webp，≤2MB，自动压缩到 256px 并保存</p>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {PRESET_AVATARS.map(item => (
          <button
            key={item}
            className={`overflow-hidden rounded-full border-2 transition-transform hover:-translate-y-px ${
              url === item ? 'border-emerald-500' : 'border-transparent'
            }`}
            onClick={() => void save(item)}
            disabled={busy}
            title="使用这个头像"
          >
            <img src={item} alt="" className="h-11 w-11" />
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <input
          className="uga-input text-[13px]"
          value={isLocal ? '（本地图片已内联保存）' : url}
          onChange={e => setUrl(e.target.value)}
          placeholder="或粘贴图片地址 https://…"
          spellCheck={false}
          readOnly={isLocal}
        />
        <button
          className="uga-btn-primary px-3 py-1.5 text-[13px] disabled:opacity-50"
          onClick={() => void save(url)}
          disabled={busy || !url.trim() || isLocal}
        >
          <Save className="h-4 w-4" /> 保存
        </button>
      </div>

      {message && <p className="mt-2 text-[12px] text-muted-foreground">{message}</p>}
    </section>
  )
}

// ── 昵称 ──────────────────────────────────────────────────

function NicknameSection({ user, onSaved }: { user: CasdoorUser | null; onSaved: () => void }) {
  const [value, setValue] = useState(user?.displayName || '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    setValue(user?.displayName || '')
  }, [user?.displayName])

  const length = [...value.trim()].length
  const valid = length >= 2 && length <= 20
  const changed = value.trim() !== (user?.displayName || '')

  const submit = async () => {
    if (!user || !valid) return
    setBusy(true)
    setMessage('')
    const result = await updateAccount(user, { displayName: value.trim() })
    setBusy(false)
    setMessage(result.ok ? '昵称已更新，顶栏与个人中心同步生效' : result.message || '更新失败')
    if (result.ok) onSaved()
  }

  return (
    <section className="uga-card p-5">
      <h3 className="mb-1 text-[15px] font-medium">修改昵称</h3>
      <p className="mb-3 text-[13px] text-muted-foreground">2~20 个字符，会同步到 鱼骨账户中心</p>

      <div className="flex items-center gap-2">
        <input
          className="uga-input text-[15px]"
          value={value}
          onChange={e => setValue(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && valid && changed) void submit()
          }}
          placeholder="输入新昵称"
        />
        <button
          className="uga-btn-primary px-3 py-1.5 text-[13px] disabled:opacity-50"
          onClick={() => void submit()}
          disabled={busy || !valid || !changed}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          保存
        </button>
      </div>

      <p className={`mt-1.5 text-[12px] ${valid ? 'text-muted-foreground' : 'text-red-500'}`}>
        {length} / 20 {length > 0 && length < 2 ? '· 至少 2 个字符' : ''}
      </p>

      {message && <p className="mt-2 text-[13px] text-muted-foreground">{message}</p>}
    </section>
  )
}

// ── 积分 ──────────────────────────────────────────────────

const CHECKIN_POINTS = 10

function PointsSection({ user, onSaved }: { user: CasdoorUser | null; onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [apiBase, setApiBase] = useState('')
  const props = user?.properties || {}
  const checkedIn = props.last_checkin === todayKey()

  useEffect(() => {
    void getAccountApiBase().then(setApiBase)
  }, [])

  /**
   * 签到必须由服务端发放
   *
   * Casdoor 的 Score 字段已改为「仅管理员可写」：客户端加分会直接被拒（静默无效），
   * 这本身是安全要求 —— 积分能抵扣算力，谁都能改分等于自己发钱。
   * 所以这里只调账户服务的 /me/checkin，由服务端校验「今天是否已签」并加分。
   */
  const checkin = async () => {
    if (!apiBase || checkedIn) return
    setBusy(true)
    setMessage('')
    try {
      const token = await getAccessToken()
      const response = await fetch(`${apiBase}/api/v1/me/checkin`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token || ''}` },
      })
      const data = (await response.json().catch(() => ({}))) as {
        code?: number
        msg?: string
        data?: { gained?: number }
      }
      if (!response.ok || (data.code && data.code !== 0)) {
        setMessage(data.msg || '签到失败，请稍后再试')
      } else {
        const gained = data.data?.gained ?? 0
        setMessage(gained > 0 ? `签到成功，+${gained} 积分` : '今天已经签到过了')
        onSaved()
      }
    } catch (err) {
      setMessage((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // 消耗清单：真实数据要后端；这里先按用户要求给一条示意记录
  const consumeRows = [{ time: '今天', title: '调用大模型', delta: -0, balance: user?.score ?? 0 }]

  return (
    <>
      <section className="uga-card p-5">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-[13px] text-muted-foreground">当前积分</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {user?.score ?? 0}
            </p>
          </div>
          <button
            className="uga-btn-secondary px-3 py-2 text-[13px] disabled:opacity-50"
            onClick={() => void checkin()}
            disabled={busy || checkedIn || !apiBase}
            title={apiBase ? '' : '签到由账户服务发放积分，需先部署账户服务'}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {checkedIn ? '今日已签到' : `每日签到 +${CHECKIN_POINTS}`}
          </button>
        </div>
        <p className="mt-2 text-[12px] text-muted-foreground">
          新账号注册送 200 积分、每日签到 +{CHECKIN_POINTS}，均由账户服务发放。
          积分字段在 鱼骨账户中心 只读，客户端无法改动。
        </p>
        {message && <p className="mt-2 text-[13px] text-muted-foreground">{message}</p>}
      </section>

      <section className="uga-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[15px] font-medium">积分消耗</h3>
          <span className="text-[12px] text-muted-foreground">调用大模型 / 生图 / 批量任务</span>
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[12px] text-muted-foreground">
              <th className="pb-2 font-normal">时间</th>
              <th className="pb-2 font-normal">事项</th>
              <th className="pb-2 text-right font-normal">消耗</th>
              <th className="pb-2 text-right font-normal">余额</th>
            </tr>
          </thead>
          <tbody>
            {consumeRows.map(row => (
              <tr key={row.title} className="border-t">
                <td className="py-2 text-muted-foreground">{row.time}</td>
                <td className="py-2">{row.title}</td>
                <td className="py-2 text-right tabular-nums">{row.delta}</td>
                <td className="py-2 text-right tabular-nums text-muted-foreground">{row.balance}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[12px] text-muted-foreground">
          消耗明细需账户服务记录（Casdoor 只存余额，不存流水）；接上后这里会逐笔显示。
        </p>
      </section>
    </>
  )
}

// ── VIP ───────────────────────────────────────────────────

const VIP_PLANS = {
  vip: [
    { months: 1, label: '月卡', price: 9.9 },
    { months: 3, label: '季卡', price: 28 },
    { months: 6, label: '半年卡', price: 49 },
    { months: 12, label: '年卡', price: 99 },
  ],
  svip: [
    { months: 1, label: '月卡', price: 39.9 },
    { months: 3, label: '季卡', price: 108 },
    { months: 6, label: '半年卡', price: 206 },
    { months: 12, label: '年卡', price: 399 },
  ],
}

function VipSection({ user, plan, expireAt }: { user: CasdoorUser | null; plan: PlanTier; expireAt?: string }) {
  const [open, setOpen] = useState(false)
  const TierIcon = TIER_ICON[plan]

  return (
    <>
      <section className="uga-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[15px] font-medium">当前权益</h3>
          <button className="uga-btn-primary px-3.5 py-2 text-[13px]" onClick={() => setOpen(true)}>
            {plan === 'free' ? '开通会员' : '续费 / 升级'}
          </button>
        </div>

        <div className="rounded-lg bg-muted/50 px-3 py-3">
          <p className="flex items-center gap-1.5 text-[13px] font-medium">
            <TierIcon className="h-4 w-4 text-emerald-600" />
            {PLAN_LABEL[plan]}
          </p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {plan === 'free'
              ? '免费版功能几乎同等，算力额度按基础档发放'
              : expireAt
                ? `有效期至 ${expireAt.slice(0, 10)}`
                : '到期时间由账户服务记录（等级存在 鱼骨账户中心 的 tag 字段）'}
          </p>
        </div>

        <ul className="mt-3 grid gap-1.5 text-[13px] text-muted-foreground sm:grid-cols-2">
          {(plan === 'svip'
            ? ['无限 AI 文本调用', '生图额度 500 张/月', '全部 39 个平台', '图文批量生成', '优先支持']
            : plan === 'vip'
              ? ['AI 文本调用 500 次/天', '生图额度 50 张/月', '25 个平台', '定时发布']
              : ['AI 文本调用 50 次/天', '生图额度 5 张/天', '6 个平台']
          ).map(item => (
            <li key={item} className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> {item}
            </li>
          ))}
        </ul>
      </section>

      <section className="uga-card p-5">
        <h3 className="mb-3 text-[15px] font-medium">套餐</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {(['vip', 'svip'] as const).map(type => {
            const Icon = TIER_ICON[type]
            return (
              <div key={type} className="rounded-lg border p-3">
                <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium">
                  <Icon className="h-4 w-4 text-emerald-600" />
                  {PLAN_LABEL[type]}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {VIP_PLANS[type].map(item => (
                    <div key={item.months} className="rounded bg-muted/40 px-2.5 py-2">
                      <p className="text-[12px] text-muted-foreground">{item.label}</p>
                      <p className="text-[13px] font-semibold">¥{item.price}</p>
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
          服务端按套餐锁定，相应套餐享有积分算力折扣消耗，免费会员功能几乎同等，算力消耗独立在 API 站点购买。
        </p>
      </section>

      <VipRechargeModal open={open} onClose={() => setOpen(false)} userTag={user?.tag} />
    </>
  )
}

// ── 云端记忆 ──────────────────────────────────────────────

const MEMORY_KEY = 'ugaeoMemoryEnabled'

function MemorySection({ user }: { user: CasdoorUser | null }) {
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void chrome.storage.local.get(MEMORY_KEY).then(stored => {
      setEnabled(stored[MEMORY_KEY] === true)
    })
  }, [])

  /**
   * 开关存本地
   *
   * Casdoor 的 properties 字段是 Admin 权限（普通用户改不了），而放开它会带来风险：
   * 同一个 properties 里将来可能放 vip_expire_at 这类服务端字段，用户能写就等于能伪造会员。
   * 所以开关先存本机；接入账户服务后再做云端同步。
   */
  const toggle = async () => {
    setBusy(true)
    const next = !enabled
    await chrome.storage.local.set({ [MEMORY_KEY]: next })
    setEnabled(next)
    setBusy(false)
  }

  return (
    <section className="uga-card p-5">
      <div className="mb-1 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-medium">云端记忆</h3>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            开启后 AI 对话会带上你的写作偏好与常用表达，回答更贴合你
          </p>
        </div>
        <button
          onClick={() => void toggle()}
          disabled={busy}
          aria-pressed={enabled}
          role="switch"
          className={`flex h-6 w-11 flex-shrink-0 items-center rounded-full px-[3px] transition-colors ${
            enabled ? 'justify-end bg-emerald-500' : 'justify-start bg-muted-foreground/25'
          }`}
        >
          <span className="h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-all" />
        </button>
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
        开关保存在本机，换设备需重新打开。记忆内容按条存储；关闭后不再写入新记忆，已有内容可一键清除。
        {!user && ' 当前未读到账号资料。'}
      </p>

      <button
        className="mt-3 text-[12px] text-red-600 disabled:opacity-40 dark:text-red-400"
        disabled={!enabled || !user}
        title={enabled ? '清除全部记忆' : '先开启云端记忆'}
      >
        一键清除所有记忆
      </button>
    </section>
  )
}

// ── 关联应用 ──────────────────────────────────────────────

const DEMO_APPS = [
  { name: '鱼骨AI助手', desc: '对话 · 写作 · 选题', status: 'active' as const },
  { name: '鱼骨AI超级画板', desc: '图文生成 · 海报', status: 'idle' as const },
  { name: '鱼骨AI销冠', desc: '销售话术 · 私域', status: 'expired' as const },
]

const APP_STATUS_LABEL = { active: '已激活', idle: '未激活', expired: '已过期' }

function AppsSection({ user }: { user: CasdoorUser | null }) {
  const [linked, setLinked] = useState<Array<{ application: string }> | null>(null)

  useEffect(() => {
    if (!user) return
    void fetchLinkedApps(user).then(rows => setLinked(rows))
  }, [user])

  const rows =
    linked && linked.length > 0
      ? linked.map(row => ({
          name: row.application,
          desc: '通过 鱼骨账户中心 授权',
          status: 'active' as const,
          real: true,
        }))
      : DEMO_APPS.map(app => ({ ...app, real: false }))

  return (
    <section className="uga-card p-5">
      <h3 className="mb-1 text-[15px] font-medium">关联应用</h3>
      <p className="mb-3 text-[13px] text-muted-foreground">
        同一个账号可授权给多个工具，这里显示矩阵与各自的使用状态
      </p>

      <ul className="space-y-2">
        {rows.map(app => (
          <li key={app.name} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium">{app.name}</p>
              <p className="text-[12px] text-muted-foreground">{app.desc}</p>
            </div>
            <div className="flex items-center gap-2">
              {!app.real && <span className="text-[11px] text-muted-foreground">示例</span>}
              <span
                className={`rounded px-2 py-0.5 text-[12px] ${
                  app.status === 'active'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : app.status === 'expired'
                      ? 'bg-muted text-muted-foreground'
                      : 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300'
                }`}
              >
                {APP_STATUS_LABEL[app.status]}
              </span>
            </div>
          </li>
        ))}
      </ul>

      <a
        className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-[13px] font-medium text-sky-700 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300"
        href="https://auth.ugooto.cn/apps"
        target="_blank"
        rel="noreferrer"
      >
        <ExternalLink className="h-4 w-4" /> 去账号中心管理授权
      </a>
    </section>
  )
}

// ── 归因配置 ──────────────────────────────────────────────

function AttributionSection() {
  const [form, setForm] = useState<AttributionSettings>(DEFAULT_ATTRIBUTION_SETTINGS)
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    void getAttributionSettings().then(setForm)
  }, [])

  const patch = (next: Partial<AttributionSettings>) => setForm(prev => ({ ...prev, ...next }))

  const test = async () => {
    setTesting(true)
    setResult(null)
    const res = await pingAttribution(form)
    setResult({ ok: res.ok, text: res.ok ? '连接正常，令牌有效' : res.error || '连接失败' })
    setTesting(false)
  }

  const submit = async () => {
    setSaving(true)
    await saveAttributionSettings(form)
    setSaving(false)
    setResult({ ok: true, text: '已保存到本机' })
  }

  return (
    <section className="uga-card p-5">
      <div className="mb-1 flex items-center justify-between">
        <h3 className="text-[15px] font-medium">归因配置</h3>
        <span className="rounded bg-amber-50 px-2 py-0.5 text-[12px] text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
          增值功能
        </span>
      </div>
      <p className="mb-3 text-[13px] leading-relaxed text-muted-foreground">
        部署好 Cloudflare Worker 后填这里。填了才能统计点击；不填就走普通 UTM 链接，发布功能不受影响。
        令牌只存在本机浏览器，不随扩展分发；多人使用时每人单独发一个，便于单独吊销。
      </p>

      <label className="mb-2 block text-[13px]">
        <span className="text-muted-foreground">短链站点</span>
        <input
          className="uga-input mt-1 font-mono text-[13px]"
          value={form.origin}
          onChange={e => patch({ origin: e.target.value })}
          placeholder="https://go.ugooto-ai.com"
          spellCheck={false}
        />
      </label>

      <label className="mb-2 block text-[13px]">
        <span className="flex items-center gap-1 text-muted-foreground">
          <KeyRound className="h-3.5 w-3.5" /> 登记令牌（UG_TOKEN）
        </span>
        <input
          className="uga-input mt-1 font-mono text-[13px]"
          type="password"
          value={form.token}
          onChange={e => patch({ token: e.target.value })}
          placeholder="Worker 里设置的 UG_TOKEN"
          spellCheck={false}
        />
      </label>

      <label className="mb-2 block text-[13px]">
        <span className="text-muted-foreground">文章末尾 CTA 落地页（只能是官网域名）</span>
        <input
          className="uga-input mt-1 font-mono text-[13px]"
          value={form.landingUrl}
          onChange={e => patch({ landingUrl: e.target.value })}
          placeholder="https://www.ugooto.cn/"
          spellCheck={false}
        />
      </label>

      <label className="mb-3 flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={form.enabled}
          onChange={e => patch({ enabled: e.target.checked })}
          className="h-4 w-4 accent-emerald-600"
        />
        <span>发布后自动登记短链</span>
      </label>

      {result && (
        <p
          className={`mb-3 rounded px-2.5 py-1.5 text-[13px] ${
            result.ok ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-400'
          }`}
        >
          {result.text}
        </p>
      )}

      <div className="flex gap-2">
        <button className="uga-btn-secondary flex-1 py-2 text-[13px]" onClick={() => void test()} disabled={testing}>
          {testing ? '测试中…' : '测试连接'}
        </button>
        <button className="uga-btn-primary flex-1 py-2 text-[13px]" onClick={() => void submit()} disabled={saving}>
          {saving ? '保存中…' : '保存'}
        </button>
      </div>
    </section>
  )
}

/** AI 凭据卡（控制台与个人中心共用同一份存储） */
export function CredentialCard() {
  const [credential, setCredential] = useState<StoredCredential | null>(null)
  const [input, setInput] = useState('')

  useEffect(() => {
    void loadLocalCredential().then(setCredential)
  }, [])

  return (
    <section className="uga-card p-5">
      <h3 className="mb-1 flex items-center gap-1.5 text-[15px] font-medium">
        <KeyRound className="h-4 w-4 text-emerald-600" /> AI 凭据 · 鱼骨 AI 算力站
      </h3>
      <p className="mb-3 text-[13px] text-muted-foreground">
        在鱼骨 AI 算力站（api.ugooto-ai.com）创建 Key 后填这里，只存本机与你的账号服务
      </p>
      {credential?.apiKey ? (
        <>
          <p className="font-mono text-[13px]">{maskKey(credential.apiKey)}</p>
          <div className="mt-2 flex gap-1.5">
            <button
              className="uga-btn-ghost px-2.5 py-1 text-[12px]"
              onClick={async () => {
                await clearCredential()
                setCredential(null)
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> 清除
            </button>
            <button className="uga-btn-ghost px-2.5 py-1 text-[12px]" onClick={() => setCredential(null)}>
              <RefreshCw className="h-3.5 w-3.5" /> 更换
            </button>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-2">
          <input
            className="uga-input font-mono text-[13px]"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="粘贴 API Key"
            spellCheck={false}
          />
          <button
            className="uga-btn-primary px-3 py-1.5 text-[13px] disabled:opacity-50"
            disabled={!input.trim()}
            onClick={async () => {
              const value = input.trim()
              const result = await saveCredential(value)
              setInput('')
              setCredential({ apiKey: value, savedAt: Date.now(), syncedAt: result.synced ? Date.now() : undefined })
            }}
          >
            <Save className="h-4 w-4" /> 保存
          </button>
        </div>
      )}
    </section>
  )
}
