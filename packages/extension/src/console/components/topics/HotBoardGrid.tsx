import { Flame, Loader2, PenLine, RefreshCw, Star } from 'lucide-react'
import { HOT_PLATFORMS, type HotBoard, type HotItem, type HotPlatformId } from '@ugaeo/core'

export function hotFavoriteKey(platform: string, title: string): string {
  return `${platform}|${title}`
}

interface Props {
  boards: HotBoard[]
  loading: boolean
  activePlatform: HotPlatformId | 'all'
  onActivePlatform: (platform: HotPlatformId | 'all') => void
  favoriteKeys: Set<string>
  onUse: (board: HotBoard, item: HotItem) => void
  onFavorite: (board: HotBoard, item: HotItem) => void
  onRefresh: () => void
}

function clockOf(ts: number): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 热点雷达：六平台榜单（v5.1） */
export function HotBoardGrid({
  boards,
  loading,
  activePlatform,
  onActivePlatform,
  favoriteKeys,
  onUse,
  onFavorite,
  onRefresh,
}: Props) {
  const boardOf = (platform: HotPlatformId): HotBoard | undefined => boards.find(b => b.platform === platform)
  const updatedAt = boards.reduce((max, board) => Math.max(max, board.fetchedAt || 0), 0)
  const visible: HotBoard[] =
    activePlatform === 'all'
      ? HOT_PLATFORMS.map(meta => boardOf(meta.id) || { platform: meta.id, name: meta.name, items: [], fetchedAt: 0, source: 'direct' as const })
      : [
          boardOf(activePlatform) || {
            platform: activePlatform,
            name: HOT_PLATFORMS.find(p => p.id === activePlatform)?.name || activePlatform,
            items: [],
            fetchedAt: 0,
            source: 'direct' as const,
          },
        ]
  const allEmpty = !loading && boards.length > 0 && boards.every(board => board.items.length === 0)

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-base font-semibold">
            <Flame className="h-4 w-4 text-orange-500" />
            热点雷达
          </h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            多平台实时热搜，挑值得蹭的选题，一键交给 AI 做成你的内容
            {updatedAt > 0 ? ` · ${clockOf(updatedAt)} 更新` : ''}
          </p>
        </div>
        <button
          className="uga-btn-secondary px-3 py-1.5 text-xs"
          onClick={onRefresh}
          disabled={loading}
          title="重新抓取六平台热榜"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? '刷新中' : '刷新'}
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          className={`rounded-full border px-2.5 py-1 text-[11px] ${
            activePlatform === 'all' ? 'border-primary/50 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50'
          }`}
          onClick={() => onActivePlatform('all')}
        >
          全部
        </button>
        {HOT_PLATFORMS.map(meta => {
          const board = boardOf(meta.id)
          const active = activePlatform === meta.id
          return (
            <button
              key={meta.id}
              className={`rounded-full border px-2.5 py-1 text-[11px] ${
                active ? 'border-primary/50 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50'
              }`}
              onClick={() => onActivePlatform(meta.id)}
            >
              {meta.name}
              <span className="ml-1 text-[10px] opacity-70">{board?.items.length ?? '·'}</span>
            </button>
          )
        })}
      </div>

      {loading && boards.length === 0 ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {HOT_PLATFORMS.map(meta => (
            <div key={meta.id} className="uga-card animate-pulse space-y-2 p-3">
              <div className="h-3 w-16 rounded bg-muted" />
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-2.5 w-full rounded bg-muted/70" />
              ))}
            </div>
          ))}
        </div>
      ) : allEmpty ? (
        <div className="uga-card flex flex-col items-center gap-2 px-4 py-10 text-center text-xs text-muted-foreground">
          <p>热榜源暂时不可用（可能被限流或网络不通）。检查网络后再试，其它功能不受影响。</p>
          <button className="text-primary hover:underline" onClick={onRefresh}>
            重新获取
          </button>
        </div>
      ) : (
        <div className={`grid gap-3 ${activePlatform === 'all' ? 'md:grid-cols-2 xl:grid-cols-3' : 'grid-cols-1'}`}>
          {visible.map(board => {
            const meta = HOT_PLATFORMS.find(p => p.id === board.platform)
            return (
              <div key={board.platform} className="uga-card flex flex-col p-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium">{board.name || meta?.name || board.platform}</span>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{board.items.length} 条</span>
                  {board.stale && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700" title={board.error || '当前为上次缓存'}>
                      缓存
                    </span>
                  )}
                  <span className="ml-auto text-[10px] text-muted-foreground tabular-nums">
                    {board.items.length ? clockOf(board.fetchedAt) : ''}
                  </span>
                </div>

                {board.items.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-1.5 py-8 text-center text-[11px] text-muted-foreground">
                    <p>{board.error ? '该源暂时不可用' : '暂无数据'}</p>
                    <button className="text-primary hover:underline" onClick={onRefresh}>
                      重试
                    </button>
                  </div>
                ) : (
                  <ul className={`mt-2 space-y-0.5 ${activePlatform === 'all' ? 'max-h-[430px] overflow-y-auto' : 'max-h-[560px] overflow-y-auto'} pr-0.5`}>
                    {board.items.map(item => {
                      const key = hotFavoriteKey(board.platform, item.title)
                      const favorited = favoriteKeys.has(key)
                      return (
                        <li
                          key={`${board.platform}-${item.rank}`}
                          className="group flex items-start gap-1.5 rounded-md px-1.5 py-1 text-xs hover:bg-muted/60"
                        >
                          <span className="mt-0.5 w-4 flex-shrink-0 text-right text-[10px] text-muted-foreground tabular-nums">{item.rank}</span>
                          <button
                            className="min-w-0 flex-1 text-left leading-snug hover:text-primary"
                            title={`${item.title}${item.heat ? ` · ${item.heat}` : ''}（点击带入写作）`}
                            onClick={() => onUse(board, item)}
                          >
                            <span className="line-clamp-2">{item.title}</span>
                          </button>
                          {item.heat && (
                            <span className="flex-shrink-0 pt-0.5 text-[10px] tabular-nums text-muted-foreground">{item.heat}</span>
                          )}
                          <button
                            className="flex-shrink-0 rounded p-0.5 hover:bg-background"
                            title={favorited ? '已收藏为选题' : '收藏为选题'}
                            onClick={() => onFavorite(board, item)}
                          >
                            <Star className={`h-3.5 w-3.5 ${favorited ? 'fill-amber-400 text-amber-500' : 'text-muted-foreground'}`} />
                          </button>
                          <button
                            className="hidden flex-shrink-0 rounded p-0.5 text-muted-foreground hover:bg-background hover:text-primary group-hover:block"
                            title="去写作"
                            onClick={() => onUse(board, item)}
                          >
                            <PenLine className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      )}

      {loading && boards.length > 0 && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" /> 正在刷新热榜…
        </p>
      )}
    </section>
  )
}
