import { cn } from '../lib/utils'

interface Props {
  checked: boolean
  onChange: (next: boolean) => void
  /** 读屏用的名称 */
  label: string
  /** md = 设置表单（h-6 w-11）；sm = 侧边栏（h-5 w-9） */
  size?: 'sm' | 'md'
  disabled?: boolean
  className?: string
}

/**
 * 微 3D 开关
 *
 * 纯色胶囊看不出「能按」，这里叠四层做出实体按键的观感：
 * 轨道内阴影（凹槽）+ 上亮下暗渐变 + 旋钮投影与顶部高光 + 按下时的回弹。
 * 关态走中性灰，开态走主题绿，两种状态都能一眼分辨，不再是一块绿方块。
 */
export function Switch3D({ checked, onChange, label, size = 'md', disabled, className }: Props) {
  const md = size === 'md'

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'group relative inline-flex flex-shrink-0 items-center rounded-full outline-none transition-all duration-200',
        'focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-1',
        md ? 'h-6 w-11' : 'h-5 w-9',
        checked
          ? 'bg-gradient-to-b from-emerald-400 via-emerald-500 to-emerald-600 shadow-[inset_0_2px_6px_rgba(0,0,0,0.35),inset_0_-1px_1px_rgba(255,255,255,0.35),0_1px_2px_rgba(0,0,0,0.18)]'
          : 'bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400 shadow-[inset_0_2px_6px_rgba(0,0,0,0.22),inset_0_-1px_1px_rgba(255,255,255,0.65),0_1px_2px_rgba(0,0,0,0.10)]',
        disabled && 'cursor-not-allowed opacity-50',
        className,
      )}
    >
      <span
        className={cn(
          'pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-full',
          'bg-gradient-to-b from-white via-slate-50 to-slate-300',
          'shadow-[0_1px_1px_rgba(0,0,0,0.16),0_2px_3px_rgba(0,0,0,0.28),inset_0_1px_1px_#ffffff,inset_0_-1px_1px_rgba(0,0,0,0.10)]',
          'ring-1 ring-black/5 transition-transform duration-200 ease-out group-active:scale-95',
          md ? 'h-[18px] w-[18px]' : 'h-[15px] w-[15px]',
          checked ? (md ? 'translate-x-[23px]' : 'translate-x-[18px]') : 'translate-x-[3px]',
        )}
      />
    </button>
  )
}
