/**
 * 占位页：新章节在对应里程碑接入前的临时落地页。
 * 不带任何旧功能入口，避免用户误以为还能使用旧版账号/对话。
 */
export function PlaceholderPage({ title, milestone, desc }: { title: string; milestone: string; desc: string }) {
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col items-center justify-center gap-2 py-24 text-center">
      <span className="rounded-full border bg-muted/50 px-2.5 py-0.5 text-[11px] text-muted-foreground">
        {milestone} 接入
      </span>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-md text-xs leading-relaxed text-muted-foreground">{desc}</p>
    </div>
  )
}
