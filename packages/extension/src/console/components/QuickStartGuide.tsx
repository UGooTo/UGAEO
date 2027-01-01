import { useEffect, useState } from 'react'
import { ArrowUpRight, BookOpen, CheckCircle2, X } from 'lucide-react'

const STEPS: Array<{ title: string; desc: string }> = [
  {
    title: '配好 AI',
    desc: '打开左下角「AI 能力」开关；到 设置 → AI 设置 填官方鱼骨API 的 Key，选好文本与生图模型。',
  },
  {
    title: '开始创作',
    desc: '到「创作」选爆款文章或爆款图文，输入主题（可填读者、平台与篇幅），生成后进入工作台：套模板、看潜力自检、改稿与配图。',
  },
  {
    title: '攒一份自己的知识库',
    desc: '到「知识库」粘贴资料、导入文件（docx / pdf / md / HTML）或抓取当前页，也可以让 AI 整理品牌档案；创作时在「知识库引用」选择全部 / 指定资料，生成会自动附上引用来源。',
  },
  {
    title: '去发布',
    desc: '在工作台点「发布」，选平台组、看预检结果，存草稿或立即发布；爆款图文还能一键导出图片包。',
  },
  {
    title: '看效果与复盘',
    desc: '到「增长」看数据、记线索、做复盘；每周复盘会产出可启用的经验，进入「设置 → 经验库」；设置 → 数据与备份 可导出 .ugaeo 备份。',
  },
]

/**
 * 《一分钟上手操作指南》
 *
 * 挂在侧边栏「登录状态」下方，点开是 5 步上手清单，不跳页、不打断当前工作。
 * 每一条都对应控制台里真实存在的入口，不写还没上线的功能。
 */
export function QuickStartGuide() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="mx-3 mb-3 flex items-center gap-2 rounded-xl border bg-card/80 px-3 py-2.5 text-left text-xs text-foreground shadow-[0_1px_2px_hsl(215_56%_15%_/_0.04)] transition-colors hover:border-primary/35 hover:bg-card"
      >
        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
          <BookOpen className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11.5px] font-medium text-foreground">一分钟上手操作指南</span>
          <span className="block text-[10px] text-muted-foreground">5 步跑通创作 → 发布 → 复盘</span>
        </span>
        <ArrowUpRight className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[hsl(215_56%_10%_/_0.55)] p-4 backdrop-blur-sm"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="一分钟上手操作指南"
        >
          <div
            className="w-full max-w-lg rounded-2xl border bg-card p-6 shadow-[0_30px_70px_-30px_rgba(11,37,69,0.55)]"
            onClick={event => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                  <span className="uga-icon-tile h-8 w-8">
                    <BookOpen className="h-4 w-4" />
                  </span>
                  一分钟上手操作指南
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  本地优先：不登录也能用，内容保存在本机浏览器。
                </p>
              </div>
              <button
                className="uga-btn-ghost p-1"
                onClick={() => setOpen(false)}
                aria-label="关闭指南"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ol className="mt-4 space-y-3">
              {STEPS.map((step, index) => (
                <li key={step.title} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-skydeep text-[10.5px] font-semibold text-white shadow-sm">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium">{step.title}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{step.desc}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3">
              <p className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                每一步都有空态提示，跟着页面走就不会迷路
              </p>
              <button className="uga-btn-primary px-3 py-1.5 text-xs" onClick={() => setOpen(false)}>
                知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
