import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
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
} from 'lucide-react'
import {
  PLAN_LABEL,
  fetchAccount,
  fetchLinkedApps,
  planFromTag,
  updateAccount,
  type CasdoorUser,
  type LinkedApp,
} from '../../lib/casdoor'
import {
  clearCredential,
  getAccountApiBase,
  loadLocalCredential,
  maskKey,
  saveCredential,
  type StoredCredential,
} from '../../lib/credential-vault'
import { getSession, signOut, type AccountSession } from '../../lib/oidc'
import { VipRechargeModal } from '../components/VipRechargeModal'

type Tab = 'profile' | 'nickname' | 'points' | 'vip' | 'memory' | 'apps' | 'attribution'

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'profile', label: '账号信息' },
  { id: 'nickname', label: '修改昵称' },
  { id: 'points', label: '积分明细' },
  { id: 'vip', label: 'VIP 会员' },
  { id: 'memory', label: '云端记忆' },
  { id: 'apps', label: '关联产品' },
  { id: 'attribution', label: '归因短链' },
]

/**
 * 个人中心
 *
 * 数据来源分两类，界面上明确区分：
 * - 身份与积分/等级：直接读 Casdoor（get-account），改昵称头像也写回 Casdoor
 * - 记忆 / 归因明细 / 充值订单：属于业务数据，需要账户服务；未配置时如实说明，不做假数据
 */
export function ProfilePage() {
  const [session, setSession] = useState<AccountSession | null>(null)
  const [user, setUser] = useState<CasdoorUser | null>(null)
  const [tab, setTab] = useState<Tab>('profile')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [apiBase, setApiBase] = useState('')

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
    if (!account) setError('读不到账号资料，可能是登录已过期，请重新登录')
    setUser(account)
    setApiBase(await getAccountApiBase())
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (loading) {
    return (
      <div className="mx-auto flex max-w-[1080px] items-center justify-center p-16 text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> 正在读取账号资料…
      </div>
    )
  }

  if (!session) {
    return (
      <div className="uga-card mx-auto max-w-[520px] p-8 text-center">
        <User className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
        <p className="text-sm font-medium">还没有登录</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          登录后这里会显示账号、积分、会员权益与 AI 凭据
        </p>
        <button className="uga-btn-primary mt-4 px-4 py-2 text-xs" onClick={() => (window.location.hash = '/')}>
          回到首页登录
        </button>
      </div>
    )
  }

  const plan = planFromTag(user?.tag)
  const expireAt = user?.properties?.vip_expire_at

  return (
    <div className="mx-auto grid w-full max-w-[1080px] gap-4 lg:grid-cols-[200px_minmax(0,1fr)]">
      {/* 左栏：分组导航（照个人中心的习惯，账号相关的都收在这里） */}
      <aside className="uga-card h-fit p-2">
        <nav className="space-y-0.5">
          {TABS.map(item => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`w-full rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                tab === item.id ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="my-1 border-t" />
          <button
            className="w-full rounded-md px-2.5 py-1.5 text-left text-xs text-red-600 hover:bg-muted dark:text-red-400"
            onClick={async () => {
              await signOut()
              window.location.hash = '/'
            }}
          >
            <LogOut className="mr-1 inline h-3 w-3" /> 退出登录
          </button>
        </nav>
      </aside>

      <div className="space-y-4">
        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
            <span className="flex-1">{error}</span>
            <button className="uga-btn-secondary px-2 py-1 text-[11px]" onClick={() => void load()}>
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
        {tab === 'points' && <PointsSection user={user} apiBase={apiBase} />}
        {tab === 'vip' && <VipSection user={user} plan={plan} expireAt={expireAt} apiBase={apiBase} />}
        {tab === 'memory' && <MemorySection apiBase={apiBase} />}
        {tab === 'apps' && <AppsSection user={user} />}
        {tab === 'attribution' && <AttributionSection apiBase={apiBase} />}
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
  plan: ReturnType<typeof planFromTag>
  expireAt?: string
  onSaved: () => void
}) {
  return (
    <>
      <section className="uga-card p-5">
        <div className="flex flex-wrap items-center gap-4">
          {user?.avatar ? (
            <img src={user.avatar} alt="" className="h-16 w-16 rounded-full object-cover" />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-b from-emerald-400 to-emerald-600 text-xl font-semibold text-white">
              {(user?.displayName || session.email || 'U').slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold">{user?.displayName || '未设置昵称'}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{user?.email || session.email || '未提供邮箱'}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10.5px]">
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                {PLAN_LABEL[plan]}
              </span>
              {expireAt && <span className="text-muted-foreground">到期 {expireAt.slice(0, 10)}</span>}
              <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                {user?.score ?? 0} 积分
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="uga-card p-5">
        <h3 className="mb-3 text-sm font-medium">基本资料</h3>
        <dl className="grid gap-2 text-xs sm:grid-cols-2">
          <Row label="用户名" value={user?.name || '—'} mono />
          <Row label="显示名称" value={user?.displayName || '—'} />
          <Row label="邮箱" value={user?.email || '—'} />
          <Row label="手机" value={user?.phone ? user.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') : '—'} />
          <Row label="账号 ID" value={session.sub} mono />
          <Row label="会员等级" value={PLAN_LABEL[plan]} />
        </dl>
        <p className="mt-3 text-[10.5px] leading-relaxed text-muted-foreground">
          资料存在 Casdoor（auth.ugooto.cn），修改后即时生效并同步到所有设备。
        </p>
      </section>

      <AvatarSection user={user} onSaved={onSaved} />
    </>
  )
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 rounded-md bg-muted/40 px-2.5 py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`truncate ${mono ? 'font-mono text-[10.5px]' : ''}`} title={value}>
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
    if (!user) return
    setBusy(true)
    setMessage('')
    const result = await updateAccount(user, { avatar: next })
    setBusy(false)
    if (result.ok) {
      setMessage('头像已更新')
      onSaved()
    } else {
      setMessage(result.message || '更新失败')
    }
  }

  /** 本地上传：压到 96KB 以内的 dataURL，Casdoor 的 avatar 字段能接受 URL 或 dataURL */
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

  return (
    <section className="uga-card p-5">
      <h3 className="mb-3 text-sm font-medium">头像</h3>

      <div className="flex flex-wrap items-center gap-2">
        <label className="uga-btn-secondary cursor-pointer px-2.5 py-1.5 text-xs">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
          上传图片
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
        <span className="text-[10.5px] text-muted-foreground">jpg / png / webp，≤2MB，自动压缩到 256px</span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {PRESET_AVATARS.map(item => (
          <button
            key={item}
            className="overflow-hidden rounded-full border transition-transform hover:-translate-y-px"
            onClick={() => void save(item)}
            disabled={busy}
            title="使用这个头像"
          >
            <img src={item} alt="" className="h-10 w-10" />
          </button>
        ))}
      </div>

      <div className="mt-3 flex items-center gap-1.5">
        <input
          className="uga-input text-xs"
          value={url.startsWith('data:') ? '（已选择本地图片）' : url}
          onChange={e => setUrl(e.target.value)}
          placeholder="或粘贴图片地址 https://…"
          spellCheck={false}
          readOnly={url.startsWith('data:')}
        />
        <button
          className="uga-btn-primary px-2.5 py-1 text-[11px] disabled:opacity-50"
          onClick={() => void save(url)}
          disabled={busy || !url.trim() || url.startsWith('data:')}
        >
          <Save className="h-3 w-3" /> 保存
        </button>
      </div>

      {message && <p className="mt-2 text-[11px] text-muted-foreground">{message}</p>}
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
    setMessage(result.ok ? '昵称已更新' : result.message || '更新失败')
    if (result.ok) onSaved()
  }

  return (
    <section className="uga-card p-5">
      <h3 className="mb-1 text-sm font-medium">修改昵称</h3>
      <p className="mb-3 text-[11px] text-muted-foreground">2~20 个字符，会同步到 Casdoor 账号</p>

      <div className="flex items-center gap-1.5">
        <input
          className="uga-input text-sm"
          value={value}
          onChange={e => setValue(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && valid && changed) void submit()
          }}
          placeholder="输入新昵称"
        />
        <button
          className="uga-btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
          onClick={() => void submit()}
          disabled={busy || !valid || !changed}
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          保存
        </button>
      </div>

      <p className={`mt-1.5 text-[10.5px] ${valid ? 'text-muted-foreground' : 'text-red-500'}`}>
        {length} / 20 {length > 0 && length < 2 ? '· 至少 2 个字符' : ''}
      </p>

      {message && <p className="mt-2 text-[11px] text-muted-foreground">{message}</p>}

      <p className="mt-3 text-[10.5px] leading-relaxed text-muted-foreground">
        昵称占用的唯一性校验与敏感词过滤在 Casdoor 侧：改完若命中禁用词，Casdoor 会拒绝并返回原因。
      </p>
    </section>
  )
}

// ── 积分 ──────────────────────────────────────────────────

function PointsSection({ user, apiBase }: { user: CasdoorUser | null; apiBase: string }) {
  return (
    <>
      <section className="uga-card p-5">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-[11px] text-muted-foreground">当前积分</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {user?.score ?? 0}
            </p>
          </div>
          <button
            className="uga-btn-secondary px-2.5 py-1.5 text-xs disabled:opacity-50"
            disabled={!apiBase}
            title={apiBase ? '每日签到' : '需要部署账户服务后才能签到'}
          >
            <Sparkles className="h-3.5 w-3.5" /> 每日签到
          </button>
        </div>
        <p className="mt-2 text-[10.5px] text-muted-foreground">
          积分存 Casdoor 的 <span className="font-mono">score</span> 字段，账号在哪台设备登录都一致。
        </p>
      </section>

      <section className="uga-card p-5">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-medium">积分明细</h3>
          <span className="text-[10.5px] text-muted-foreground">签到 / 消费 / 活动</span>
        </div>
        {apiBase ? (
          <p className="text-[11px] text-muted-foreground">连接中…</p>
        ) : (
          <EmptyHint
            title="明细需要账户服务"
            desc="Casdoor 只存「当前余额」，不存流水。要在个人中心看到逐笔增减，需要在你的轻量服务器上跑账户服务（接口契约见 docs/账号服务-API.md）。"
          />
        )}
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

function VipSection({
  user,
  plan,
  expireAt,
  apiBase,
}: {
  user: CasdoorUser | null
  plan: ReturnType<typeof planFromTag>
  expireAt?: string
  apiBase: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <section className="uga-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-medium">当前权益</h3>
          <button className="uga-btn-primary px-3 py-1.5 text-xs" onClick={() => setOpen(true)}>
            {plan === 'free' ? '开通会员' : '续费 / 升级'}
          </button>
        </div>

        <div className="rounded-lg bg-muted/50 px-3 py-2.5">
          <p className="text-xs font-medium">{PLAN_LABEL[plan]}</p>
          <p className="mt-0.5 text-[10.5px] text-muted-foreground">
            {plan === 'free'
              ? '开通后可用 VIP 线路（更长配额、更多平台、图文批量）'
              : expireAt
                ? `有效期至 ${expireAt.slice(0, 10)}`
                : '到期时间由账户服务记录（Casdoor 的 tag 只存等级）'}
          </p>
        </div>

        <ul className="mt-3 grid gap-1.5 text-[11px] text-muted-foreground sm:grid-cols-2">
          {(plan === 'svip'
            ? ['无限 AI 文本调用', '生图额度 500 张/月', '全部 39 个平台', '图文批量生成', '优先支持']
            : plan === 'vip'
              ? ['AI 文本调用 500 次/天', '生图额度 50 张/月', '25 个平台', '定时发布']
              : ['AI 文本调用 50 次/天', '生图额度 5 张/天', '6 个平台']
          ).map(item => (
            <li key={item} className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3 w-3 text-emerald-500" /> {item}
            </li>
          ))}
        </ul>

        {plan !== 'free' && (
          <button
            className="mt-3 text-[10.5px] text-muted-foreground hover:text-foreground"
            disabled={!apiBase}
            title={apiBase ? '取消自动续费' : '需要账户服务'}
          >
            取消自动续费
          </button>
        )}
      </section>

      <section className="uga-card p-5">
        <h3 className="mb-2 text-sm font-medium">套餐</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {(['vip', 'svip'] as const).map(type => (
            <div key={type} className="rounded-lg border p-2.5">
              <p className="mb-1.5 text-xs font-medium">{PLAN_LABEL[type]}</p>
              <div className="grid grid-cols-2 gap-1.5">
                {VIP_PLANS[type].map(item => (
                  <div key={item.months} className="rounded bg-muted/40 px-2 py-1.5">
                    <p className="text-[10px] text-muted-foreground">{item.label}</p>
                    <p className="text-xs font-semibold">¥{item.price}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">
          金额由服务端按套餐锁定，前端只提交套餐 ID；支付与权益发放都在业务后端，不走 Casdoor。
        </p>
      </section>

      <VipRechargeModal
        open={open}
        onClose={() => setOpen(false)}
        apiBase={apiBase}
        userTag={user?.tag}
      />
    </>
  )
}

// ── 云端记忆 ──────────────────────────────────────────────

function MemorySection({ apiBase }: { apiBase: string }) {
  const [items] = useState<Array<{ key: string; value: string }>>([])

  return (
    <section className="uga-card p-5">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-medium">云端记忆</h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            AI 对话会自动带上这些偏好，让回答更贴合你
          </p>
        </div>
        <button className="uga-btn-secondary px-2.5 py-1 text-xs disabled:opacity-50" disabled={!apiBase}>
          <Plus className="h-3.5 w-3.5" /> 新增
        </button>
      </div>

      {!apiBase ? (
        <EmptyHint
          title="需要账户服务"
          desc="记忆存业务库 user_memories（user_id / memory_key / memory_value）。表结构与接口见 docs/账号服务-API.md，服务就绪后填地址即可启用。"
        />
      ) : items.length === 0 ? (
        <EmptyHint title="还没有记忆" desc="在 AI 对话里告诉它你的写作偏好，或点右上角「新增」手动加一条。" />
      ) : (
        <ul className="space-y-1.5">
          {items.map(item => (
            <li key={item.key} className="flex items-start justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-2">
              <div className="min-w-0">
                <p className="text-xs font-medium">{item.key}</p>
                <p className="truncate text-[10.5px] text-muted-foreground">{item.value}</p>
              </div>
              <button className="text-muted-foreground hover:text-red-500">
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <button className="mt-3 text-[10.5px] text-red-600 disabled:opacity-40 dark:text-red-400" disabled={!apiBase}>
        一键清除所有记忆
      </button>
    </section>
  )
}

// ── 关联产品 ──────────────────────────────────────────────

function AppsSection({ user }: { user: CasdoorUser | null }) {
  const [apps, setApps] = useState<LinkedApp[] | null>(null)

  useEffect(() => {
    if (!user) return
    void fetchLinkedApps(user).then(setApps)
  }, [user])

  return (
    <section className="uga-card p-5">
      <h3 className="mb-1 text-sm font-medium">关联产品</h3>
      <p className="mb-3 text-[11px] text-muted-foreground">
        同一个账号可授权给多个工具；这里显示你实际用过（签发过 Token）的应用
      </p>

      {apps === null ? (
        <p className="text-[11px] text-muted-foreground">读取中…</p>
      ) : apps.length === 0 ? (
        <EmptyHint title="暂无关联的产品" desc="在 Casdoor 里为其他工具创建应用并授权后，这里会出现记录。" />
      ) : (
        <ul className="space-y-1.5">
          {apps.map(app => {
            const expired = app.expiresAt > 0 && app.expiresAt < Date.now()
            return (
              <li key={app.application} className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{app.application}</p>
                  <p className="text-[10px] text-muted-foreground">
                    最近使用 {new Date(app.lastUsedAt).toLocaleDateString('zh-CN')}
                  </p>
                </div>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                    expired
                      ? 'bg-muted text-muted-foreground'
                      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                  }`}
                >
                  {expired ? '已过期' : '已激活'}
                </span>
              </li>
            )
          })}
        </ul>
      )}

      <a
        className="uga-btn-secondary mt-3 inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
        href="https://auth.ugooto.cn"
        target="_blank"
        rel="noreferrer"
      >
        <ExternalLink className="h-3 w-3" /> 去账号中心管理授权
      </a>
    </section>
  )
}

// ── 归因 ──────────────────────────────────────────────────

const UG_TOKEN_KEY = 'ugToken'

function AttributionSection({ apiBase }: { apiBase: string }) {
  const [token, setToken] = useState('')
  const [saved, setSaved] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void chrome.storage.local.get(UG_TOKEN_KEY).then(stored => {
      const value = (stored[UG_TOKEN_KEY] as string) || ''
      setToken(value)
      setSaved(value)
    })
  }, [])

  const persist = async () => {
    const value = token.trim()
    if (value) await chrome.storage.local.set({ [UG_TOKEN_KEY]: value })
    else await chrome.storage.local.remove(UG_TOKEN_KEY)
    setSaved(value)
  }

  return (
    <>
      <section className="uga-card p-5">
        <h3 className="mb-1 text-sm font-medium">推广码 / 归因令牌</h3>
        <p className="mb-3 text-[11px] text-muted-foreground">
          从推广链接带进来的 UG_TOKEN 会记在这里，发布内容时用于归因短链
        </p>

        <div className="flex items-center gap-1.5">
          <input
            className="uga-input font-mono text-xs"
            value={token}
            onChange={e => setToken(e.target.value)}
            placeholder="粘贴推广码，或从推广链接自动带入"
            spellCheck={false}
          />
          <button className="uga-btn-primary px-2.5 py-1 text-[11px]" onClick={() => void persist()}>
            <Save className="h-3 w-3" /> 保存
          </button>
          {saved && (
            <button
              className="uga-btn-ghost px-2 py-1 text-[11px]"
              onClick={async () => {
                await navigator.clipboard.writeText(saved).catch(() => {})
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              }}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            </button>
          )}
        </div>

        <p className="mt-2 text-[10.5px] text-muted-foreground">
          令牌只存本机；绑定到账号后才会跨设备同步（需要账户服务）。
          {!apiBase && ' 当前未配置账户服务。'}
        </p>
      </section>

      <section className="uga-card p-5">
        <h3 className="mb-2 text-sm font-medium">归因来源</h3>
        {apiBase ? (
          <p className="text-[11px] text-muted-foreground">读取中…</p>
        ) : (
          <EmptyHint
            title="来源明细需要账户服务"
            desc="user_attributions 表记录渠道、点击时间与转化状态。服务就绪后这里会显示你的来源链路。"
          />
        )}
      </section>
    </>
  )
}

// ── 通用 ──────────────────────────────────────────────────

function EmptyHint({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="rounded-lg border border-dashed px-3 py-4">
      <p className="text-xs font-medium">{title}</p>
      <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">{desc}</p>
    </div>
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
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
        <KeyRound className="h-3.5 w-3.5 text-emerald-600" /> AI 凭据
      </h3>
      {credential?.apiKey ? (
        <>
          <p className="font-mono text-xs">{maskKey(credential.apiKey)}</p>
          <div className="mt-2 flex gap-1.5">
            <button
              className="uga-btn-ghost px-2 py-1 text-[10.5px]"
              onClick={async () => {
                await clearCredential()
                setCredential(null)
              }}
            >
              <Trash2 className="h-3 w-3" /> 清除
            </button>
            <button className="uga-btn-ghost px-2 py-1 text-[10.5px]" onClick={() => setCredential(null)}>
              <RefreshCw className="h-3 w-3" /> 更换
            </button>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-1.5">
          <input
            className="uga-input font-mono text-xs"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="粘贴 API Key"
            spellCheck={false}
          />
          <button
            className="uga-btn-primary px-2.5 py-1 text-[11px] disabled:opacity-50"
            disabled={!input.trim()}
            onClick={async () => {
              const result = await saveCredential(input)
              setInput('')
              setCredential({ apiKey: input.trim(), savedAt: Date.now(), syncedAt: result.synced ? Date.now() : undefined })
            }}
          >
            <Save className="h-3 w-3" /> 保存
          </button>
        </div>
      )}
    </section>
  )
}
