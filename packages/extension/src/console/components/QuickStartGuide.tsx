import { useEffect, useState } from 'react'
import { BookOpen, CheckCircle2, ChevronRight, X } from 'lucide-react'

interface GuideStep {
  title: string
  desc: string
  points: string[]
}

const STEPS: GuideStep[] = [
  {
    title: '配好 AI（官方鱼骨API）',
    desc: '左下角「AI 能力」卡片点「去配置 AI」（或 设置 → AI 设置）。填上 API Key 就自动开启 AI 能力，不再需要单独勾选开关。',
    points: [
      '点「测试连接」：按钮变绿即连通（思考类模型也能测通）；连接失败会直接给出中文原因',
      '「高级」默认展开：均衡（推荐）= deepseek-v4-pro + 豆包 Seedream 5.5；省算力 = deepseek-v4.1-flash + 豆包 Seedream 5.5；高质量 = GPT 最新版 + GPT 最新生图',
      '【AI逻辑/文本】【生图/成片】点右上角「拉取模型」从官方鱼骨API 在架模型里选，留「自动」按档位；点「完成」自动启用 AI 并同步侧边栏开关',
      '顺手开启「密钥保险箱」：设一个口令，以后重装扩展、换电脑，输一次口令就能恢复 API Key',
    ],
  },
  {
    title: '找选题（热点雷达 + 选题库）',
    desc: '创作页切到「找选题」：上半部分是六平台热点雷达，下半部分是自己的选题库。',
    points: [
      '热点雷达：微博 / 抖音 / 知乎 / B 站 / 头条 / 百度 Top15，10 分钟缓存，失败回退上次结果；点星标收藏、点标题直接带入写作',
      '选题库：待做 / 写作中 / 已完成，可手动新增、AI 推荐选题、拆解我的内容生成「我的模板」',
      '热榜服务可自建：设置 → 平台维护 → 热榜服务 填 Worker 地址，测试连接后保存即生效（不填默认本机直连 + 本地缓存）',
    ],
  },
  {
    title: '开始创作（爆款文章 / 爆款图文）',
    desc: '到「创作」选形态，填主题、目标读者、平台与篇幅，可套模板或带入热点；右侧「潜力自检」实时给分，不调 AI、不花钱。',
    points: [
      '潜力自检：热点势能 / 平台契合 / 标题力 / 内容结构 / 账号历史 五维，给 高 / 中 / 低 与最多 3 条改法',
      '爆款文章：工作台双栏编辑 + 预览；改写 / 扩写 / 精简、AI 出稿三档、换一批标题、AI 摘要、AI 标签、大纲改稿、AI 配图、撤销 AI 操作',
      '爆款图文：ImageTextStudio 逐页改页型与版式、6 套风格一键换肤、逐页重绘、合成 3:4 卡片并导出 PNG 图片包',
    ],
  },
  {
    title: '攒一份自己的知识库',
    desc: '到「知识库」粘贴资料、导入文件（docx / pdf / md / HTML）或抓取当前页；也可以让 AI 从资料里整理一份品牌档案。',
    points: [
      '创作时在「知识库引用」选择：全部 / 只看指定资料 / 是否带品牌档案',
      '生成结果会附上引用来源，文章里能直接看到用了哪几段资料',
      '知识库只注入相关片段，省算力；增长页能看知识库 ROI',
    ],
  },
  {
    title: '去发布（先预检，再兜底）',
    desc: '在工作台点「发布」，勾选平台组，先看预检结果（标题 / 摘要 / 标签 / 正文长度 / 图文卡片就绪度 / 平台限制），再决定怎么发。',
    points: [
      '支持存草稿、立即发布、定时发布；存草稿不调用 AI，也不需要 Key',
      '图文默认走一键发布；不支持一键图文的平台放进「图文兜底发布」：复制文案与话题 + 导出 PNG 图片包手动上传',
      '自动发布点不到按钮会退回草稿，并在发布记录里写明原因',
    ],
  },
  {
    title: '看效果与复盘',
    desc: '到「增长」看内容数据、记线索、做复盘，让工具越用越懂你的账号。',
    points: [
      '线索收集箱：来源平台 / 归因方式 / 阶段 / 金额 / 备注，支持 AI 线索提取',
      '复盘与周报：每周复盘产出可启用的经验，进入「设置 → 经验库」启用或回滚',
      '设置 → 数据与备份：导出 `.ugaeo` 备份（可选口令加密），导入前自动快照、可撤销；密钥保险箱可另导出 `ugaeo-key-vault.json`',
    ],
  },
  {
    title: '升级不丢数据',
    desc: '顶栏出现「vX.Y.Z 可用」时点开，下载 zip 覆盖原目录 → chrome://extensions 在本扩展开关上点「重新加载」。',
    points: [
      '全程不要点「移除」：移除会清空本机数据与 API Key；覆盖 + 重新加载会保留全部数据',
      '扩展 ID 固定（manifest.key），跨版本升级始终是同一个扩展',
      '如果不小心移除了：重装后在控制台顶部点「立即恢复」，输入保险箱口令即可找回 API Key',
    ],
  },
]

/**
 * 《一分钟上手操作指南》
 *
 * 挂在侧边栏「登录状态」下方，点开是分步上手清单，不跳页、不打断当前工作。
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
        type="button"
        onClick={() => setOpen(true)}
        title="点击打开《一分钟上手操作指南》"
        className="uga-sidebar-card group mx-3 mb-2.5 flex cursor-pointer items-center gap-2.5 text-left transition-colors hover:border-primary/35 hover:bg-card"
      >
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
          <BookOpen className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11.5px] font-medium text-foreground">一分钟上手操作指南</span>
          <span className="mt-0.5 block text-[10px] leading-snug text-muted-foreground">
            7 步跑通 AI 配置 → 找选题 → 创作 → 发布
          </span>
        </span>
        <span className="flex flex-shrink-0 items-center gap-0.5 rounded-full bg-accent px-2 py-0.5 text-[10px] font-medium text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
          点击展开
          <ChevronRight className="h-3 w-3" />
        </span>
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
            className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-2xl border bg-card p-6 shadow-[0_30px_70px_-30px_rgba(11,37,69,0.55)]"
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
                  本地优先：不登录也能用，内容保存在本机浏览器；填上 API Key 即自动开启 AI 能力。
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

            <ol className="mt-4 min-h-0 flex-1 space-y-3.5 overflow-y-auto pr-1">
              {STEPS.map((step, index) => (
                <li key={step.title} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-skydeep text-[10.5px] font-semibold text-white shadow-sm">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-foreground">{step.title}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{step.desc}</p>
                    <ul className="mt-1 space-y-0.5">
                      {step.points.map(point => (
                        <li key={point} className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
                          <span className="mt-[0.42em] h-1 w-1 flex-shrink-0 rounded-full bg-primary/50" />
                          <span className="min-w-0 flex-1">{point}</span>
                        </li>
                      ))}
                    </ul>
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
