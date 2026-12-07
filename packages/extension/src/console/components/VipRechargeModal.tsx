import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2, QrCode, RefreshCw, X } from 'lucide-react'
import { PLAN_LABEL, planFromTag } from '../../lib/casdoor'
import { getAccountApiBase } from '../../lib/credential-vault'

type PlanType = 'vip' | 'svip'
type Channel = 'wechat_native' | 'alipay_page'

const PLANS: Record<PlanType, Array<{ months: number; label: string; price: number }>> = {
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

const POLL_INTERVAL = 2500
const POLL_TIMEOUT = 10 * 60 * 1000

interface CreateResult {
  code_url?: string
  out_trade_no: string
  /** 支付宝返回的表单 HTML，直接注入即可跳收银台 */
  form?: string
}

/**
 * 会员充值弹窗
 *
 * 链路：选套餐 → 后端下单（金额服务端锁定）→ 微信出二维码 / 支付宝跳收银台 →
 * 前端轮询状态 → 支付成功刷新权益。
 *
 * 未配置账户服务时不做「假成功」：按钮禁用并说明缺什么，避免用户以为能付款。
 */
export function VipRechargeModal({
  open,
  onClose,
  userTag,
}: {
  open: boolean
  onClose: () => void
  userTag?: string
}) {
  const [apiBase, setApiBase] = useState('')

  useEffect(() => {
    void getAccountApiBase().then(setApiBase)
  }, [open])
  const currentPlan = planFromTag(userTag)
  const [planType, setPlanType] = useState<PlanType>(currentPlan === 'svip' ? 'svip' : 'vip')
  const [months, setMonths] = useState(12)
  const [channel, setChannel] = useState<Channel>('wechat_native')
  const [phase, setPhase] = useState<'pick' | 'paying' | 'paid'>('pick')
  const [outTradeNo, setOutTradeNo] = useState('')
  const [qr, setQr] = useState('')
  const [form, setForm] = useState('')
  const [error, setError] = useState('')
  const [remaining, setRemaining] = useState(POLL_TIMEOUT / 1000)
  const timerRef = useRef<number | null>(null)

  const price = PLANS[planType].find(item => item.months === months)?.price || 0

  useEffect(() => {
    if (!open) {
      setPhase('pick')
      setQr('')
      setForm('')
      setError('')
      setOutTradeNo('')
    }
  }, [open])

  // 支付中：轮询 + 倒计时
  useEffect(() => {
    if (phase !== 'paying' || !outTradeNo || !apiBase) return
    let stopped = false
    const started = Date.now()

    const tick = async () => {
      if (stopped) return
      setRemaining(Math.max(0, Math.round((POLL_TIMEOUT - (Date.now() - started)) / 1000)))
      if (Date.now() - started > POLL_TIMEOUT) {
        setError('二维码已过期，请关闭后重新下单')
        setPhase('pick')
        return
      }
      try {
        const response = await fetch(`${apiBase}/api/recharge/status?out_trade_no=${encodeURIComponent(outTradeNo)}`)
        const data = (await response.json()) as { code?: number; data?: { status?: string } }
        if (data?.data?.status === 'PAID') {
          setPhase('paid')
          return
        }
      } catch {
        /* 网络抖动继续轮询 */
      }
      timerRef.current = window.setTimeout(tick, POLL_INTERVAL)
    }

    timerRef.current = window.setTimeout(tick, POLL_INTERVAL)
    return () => {
      stopped = true
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [phase, outTradeNo, apiBase])

  const create = async () => {
    if (!apiBase) return
    setError('')
    try {
      const response = await fetch(`${apiBase}/api/recharge/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan_type: planType, duration_months: months, channel }),
      })
      const data = (await response.json()) as { code?: number; msg?: string; data?: CreateResult }
      if (!response.ok || (data.code && data.code !== 0)) {
        setError(data.msg || `下单失败（${response.status}）`)
        return
      }
      const result = data.data
      if (!result) {
        setError('下单返回为空')
        return
      }
      setOutTradeNo(result.out_trade_no)

      if (channel === 'alipay_page' && result.form) {
        setForm(result.form)
        setPhase('paying')
        // 支付宝收银台：在新窗口提交表单，原页面继续轮询
        const win = window.open('', '_blank')
        if (win) {
          win.document.write(result.form)
          win.document.close()
        }
        return
      }

      if (result.code_url) {
        const mod = await import('qrcode')
        const url = await mod.toDataURL(result.code_url, { margin: 1, width: 220 })
        setQr(url)
        setPhase('paying')
        return
      }

      setError('没有拿到支付链接，请稍后重试')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[75] flex items-start justify-center bg-black/45 p-6 backdrop-blur-sm"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="mt-8 w-full max-w-[560px] rounded-xl border bg-card shadow-2xl">
        <div className="flex items-start justify-between border-b px-5 py-3">
          <div>
            <h2 className="text-sm font-semibold">升级会员 / 续费</h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {currentPlan === 'free' ? '开通后立即生效' : `当前 ${PLAN_LABEL[currentPlan]}，续费在原有效期上累加`}
            </p>
          </div>
          <button className="rounded p-1 text-muted-foreground hover:bg-muted" onClick={onClose}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {phase === 'pick' && (
          <div className="space-y-3 px-5 py-4">
            <div className="grid grid-cols-2 gap-2">
              {(['vip', 'svip'] as const).map(type => {
                const active = planType === type
                return (
                  <button
                    key={type}
                    onClick={() => setPlanType(type)}
                    aria-pressed={active}
                    className={`rounded-lg border px-3 py-2 text-sm transition-all ${
                      active
                        ? 'border-emerald-500/60 bg-gradient-to-b from-emerald-400 to-emerald-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_5px_12px_-5px_rgba(16,185,129,0.8)]'
                        : 'border-emerald-200 bg-gradient-to-b from-white to-emerald-50 text-emerald-700 shadow-[inset_0_1px_0_#fff,0_2px_6px_-3px_rgba(16,185,129,0.35)] hover:-translate-y-px'
                    }`}
                  >
                    {PLAN_LABEL[type]}
                  </button>
                )
              })}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {PLANS[planType].map(item => {
                const active = months === item.months
                return (
                  <button
                    key={item.months}
                    onClick={() => setMonths(item.months)}
                    className={`rounded-lg border px-3 py-2 text-left transition-all ${
                      active
                        ? 'border-emerald-500/60 bg-gradient-to-b from-emerald-50 to-white shadow-[inset_0_1px_0_#fff,0_3px_10px_-5px_rgba(16,185,129,0.6)] dark:from-emerald-950/40 dark:to-transparent'
                        : 'border-border hover:-translate-y-px hover:bg-muted/50'
                    }`}
                  >
                    <p className="text-[10.5px] text-muted-foreground">{item.label}</p>
                    <p className="text-base font-semibold">¥{item.price}</p>
                    <p className="text-[10px] text-muted-foreground">
                      有效期 {item.months * 30} 天 · 折合 ¥{(item.price / item.months).toFixed(1)}/月
                    </p>
                  </button>
                )
              })}
            </div>

            <div>
              <p className="mb-1 text-[11px] text-muted-foreground">支付方式</p>
              <div className="flex gap-1.5">
                {([
                  { id: 'wechat_native' as Channel, label: '微信支付' },
                  { id: 'alipay_page' as Channel, label: '支付宝' },
                ]).map(item => (
                  <button
                    key={item.id}
                    onClick={() => setChannel(item.id)}
                    className={`rounded-md border px-3 py-1.5 text-xs ${
                      channel === item.id ? 'border-emerald-400 bg-emerald-50/60 dark:bg-emerald-950/30' : ''
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {!apiBase && (
              <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                <AlertCircle className="mt-0.5 h-3 w-3 flex-shrink-0" />
                还没有配置账户服务，暂时无法下单。需要后端提供 /api/recharge/create 与回调（契约见 docs/账号服务-API.md）。
              </p>
            )}

            {error && <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>}

            <div className="flex items-center justify-between border-t pt-3">
              <span className="text-xs">
                实付 <span className="text-base font-semibold text-emerald-600 dark:text-emerald-400">¥{price}</span>
              </span>
              <button
                className="uga-btn-primary px-4 py-2 text-xs disabled:opacity-50"
                onClick={() => void create()}
                disabled={!apiBase}
              >
                立即支付
              </button>
            </div>
            <p className="text-[10px] text-muted-foreground">
              金额由服务端按套餐锁定，前端不参与计算；支付结果以渠道异步通知为准。
            </p>
          </div>
        )}

        {phase === 'paying' && (
          <div className="px-5 py-6 text-center">
            {channel === 'wechat_native' ? (
              <>
                {qr ? (
                  <img src={qr} alt="微信支付二维码" className="mx-auto h-[220px] w-[220px] rounded-lg border" />
                ) : (
                  <div className="mx-auto flex h-[220px] w-[220px] items-center justify-center rounded-lg border bg-muted/40">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                )}
                <p className="mt-3 text-xs font-medium">请使用微信扫一扫完成支付</p>
                <p className="mt-1 text-[10.5px] text-muted-foreground">
                  剩余 {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
                </p>
              </>
            ) : (
              <>
                <QrCode className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
                <p className="text-xs font-medium">已在新窗口打开支付宝收银台</p>
                <p className="mt-1 text-[10.5px] text-muted-foreground">完成支付后这里会自动更新</p>
                {form && (
                  <button
                    className="uga-btn-secondary mt-2 px-2.5 py-1 text-[10.5px]"
                    onClick={() => {
                      const win = window.open('', '_blank')
                      if (win) {
                        win.document.write(form)
                        win.document.close()
                      }
                    }}
                  >
                    重新打开收银台
                  </button>
                )}
              </>
            )}

            <div className="mt-4 flex items-center justify-center gap-1.5 text-[10.5px] text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> 正在等待支付结果…
            </div>

            <button
              className="mt-3 text-[10.5px] text-muted-foreground hover:text-foreground"
              onClick={() => {
                setPhase('pick')
                setOutTradeNo('')
                setQr('')
              }}
            >
              支付遇到问题？重新下单
            </button>
          </div>
        )}

        {phase === 'paid' && (
          <div className="px-5 py-8 text-center">
            <CheckCircle2 className="mx-auto mb-2 h-9 w-9 text-emerald-500" />
            <p className="text-sm font-medium">支付成功</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              权益已发放，返回个人中心即可看到新的等级与有效期
            </p>
            <div className="mt-4 flex items-center justify-center gap-1.5">
              <button
                className="uga-btn-secondary px-3 py-1.5 text-xs"
                onClick={() => window.location.reload()}
              >
                <RefreshCw className="h-3.5 w-3.5" /> 刷新权益
              </button>
              <button className="uga-btn-primary px-3 py-1.5 text-xs" onClick={onClose}>
                完成
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
