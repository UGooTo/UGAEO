import { useState } from 'react'
import { Lock, ShieldCheck, Unlock } from 'lucide-react'
import { DEFAULT_AI_BASE_URL } from '@ugaeo/core'
import { cn } from '../lib/utils'
import { API_UNLOCK_CODE, verifyUnlockCode } from '../lib/api-unlock'

interface Props {
  value: string
  onChange: (next: string) => void
  /** 控制台与扩展弹窗的输入框样式不同，由调用方传入 */
  inputClassName?: string
  disabled?: boolean
}

/**
 * API 地址输入框（带锁）
 *
 * 默认锁定在官方中转站：地址是用户 Key 去往的地方，随手改成第三方站点等于把 Key 交出去。
 * 要改必须先点锁、输入验证码（`API_UNLOCK_CODE`），验证失败或留空则关闭弹窗并回落默认地址。
 */
export function ApiBaseUrlField({
  value,
  onChange,
  inputClassName = 'uga-input font-mono text-xs',
  disabled,
}: Props) {
  const [unlocked, setUnlocked] = useState(false)
  const [asking, setAsking] = useState(false)
  const [code, setCode] = useState('')

  const locked = !unlocked

  const closeAsk = () => {
    setAsking(false)
    setCode('')
  }

  const submitCode = () => {
    const passed = verifyUnlockCode(code)
    closeAsk()
    if (passed) {
      setUnlocked(true)
      return
    }
    // 验证失败（含留空）：关闭窗口，地址保持官方默认
    if (value !== DEFAULT_AI_BASE_URL) onChange(DEFAULT_AI_BASE_URL)
  }

  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-muted-foreground">
        API 地址（OpenAI 兼容）
      </label>

      <div className="relative">
        <input
          className={cn(
            inputClassName,
            'pr-9',
            locked && 'cursor-not-allowed bg-muted/60 text-muted-foreground',
          )}
          value={value}
          readOnly={locked}
          disabled={disabled}
          onChange={e => onChange(e.target.value)}
          placeholder={DEFAULT_AI_BASE_URL}
          spellCheck={false}
        />
        <button
          type="button"
          onClick={() => (locked ? setAsking(true) : setUnlocked(false))}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title={locked ? '解锁后才能修改（需验证合规性）' : '重新锁定'}
          aria-label={locked ? '解锁 API 地址' : '锁定 API 地址'}
        >
          {locked ? (
            <Lock className="h-3.5 w-3.5" />
          ) : (
            <Unlock className="h-3.5 w-3.5 text-primary" />
          )}
        </button>
      </div>

      <p className="mt-1 text-[11px] text-muted-foreground">
        {locked
          ? `默认锁定为官方中转站 ${DEFAULT_AI_BASE_URL}；确需更换请点右侧锁形图标验证`
          : `已解锁：留空则回落到 ${DEFAULT_AI_BASE_URL}，改完建议点下方「测试连接」`}
      </p>

      {asking && (
        <ApiUnlockDialog
          code={code}
          onCodeChange={setCode}
          onSubmit={submitCode}
          onClose={closeAsk}
        />
      )}
    </div>
  )
}

interface DialogProps {
  code: string
  onCodeChange: (next: string) => void
  onSubmit: () => void
  onClose: () => void
}

/** 验证码弹窗。独立出来便于单测与视觉核对，实际使用只在 ApiBaseUrlField 内部出现。 */
export function ApiUnlockDialog({ code, onCodeChange, onSubmit, onClose }: DialogProps) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="api-unlock-title"
        className="w-full max-w-[320px] rounded-xl border bg-card p-4 shadow-2xl"
      >
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p id="api-unlock-title" className="text-sm font-semibold">
              修改 API 地址
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              需要验证 API 的合规性，请联系官方
            </p>
          </div>
        </div>

        <input
          autoFocus
          value={code}
          onChange={e => onCodeChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') onSubmit()
            if (e.key === 'Escape') onClose()
          }}
          inputMode="numeric"
          maxLength={8}
          placeholder="请输入验证码"
          aria-label="验证码"
          className="mt-3 w-full rounded-lg border border-border bg-background px-3 py-2 text-center font-mono text-sm tracking-[0.25em] outline-none focus:ring-2 focus:ring-ring/40"
        />

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onSubmit}
            className="flex-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            确定
          </button>
        </div>
      </div>
    </div>
  )
}

export { API_UNLOCK_CODE }
