import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Send } from 'lucide-react'
import { useConsoleStore } from '../lib/store'
import { PlatformPicker } from '../components/PlatformPicker'
import { PublishSettings } from '../components/PublishSettings'
import { PublishSources } from '../components/PublishSources'
import { formatRelative } from '../lib/format'

/**
 * 主区域滚动到一定距离后收起右栏的「上次同步 / 定选题」提示
 *
 * 那两块是「还没开始发」时的引导，一旦往下翻平台列表就不该再占位置 ——
 * 更不该出现「滚上去压在吸顶的发布设置上面」这种错位。
 */
function useScrolledPast(distance = 120) {
  const [past, setPast] = useState(false)
  useEffect(() => {
    const scroller = document.querySelector('main')
    if (!scroller) return
    const onScroll = () => setPast(scroller.scrollTop > distance)
    onScroll()
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => scroller.removeEventListener('scroll', onScroll)
  }, [distance])
  return past
}

/**
 * 同步
 *
 * 这一页只做「选平台 + 发布」。
 * 写文章、提取内容、AI 生成都搬到了「AI 创作」页（一级菜单），
 * 这里只保留一个当前文章的摘要条，随时能跳回去改。
 */
export function SyncPage() {
  const { article, publishMode, draftRefs, history } = useConsoleStore()

  const publishingDrafts = publishMode === 'publish' && draftRefs.length > 0
  const scrolled = useScrolledPast()

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_360px] gap-6">
      <div className="space-y-6">
        {/* 三条来源：网页/飞书、AI 文章、AI 图文 */}
        <PublishSources />

        {/* 平台 */}
        <section className="uga-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-medium">目标平台</h2>
            <span className="text-[11px] text-muted-foreground">
              {publishMode === 'draft' ? '全部平台只存草稿' : '可直发 + AI 自动发布，词条平台需人工'}
            </span>
          </div>

          {publishingDrafts ? (
            <div className="rounded-lg border border-dashed px-4 py-8 text-center">
              <p className="text-sm">本次发布对象是已带入的 {draftRefs.length} 篇草稿</p>
              <p className="mt-1 text-xs text-muted-foreground">
                不需要重新选平台。想改成「新文章直接发布」，点右侧的「改为发布新文章」。
              </p>
            </div>
          ) : (
            <PlatformPicker />
          )}
        </section>
      </div>

      {/* 右侧操作栏 */}
      <div className="space-y-4">
        <PublishSettings />

        <section className={`uga-card p-5 text-xs text-muted-foreground ${scrolled ? 'hidden' : ''}`}>
          <h2 className="mb-2 text-sm font-medium text-foreground">上次同步</h2>
          {history[0] ? (
            <div className="space-y-1">
              <div className="truncate text-foreground">{history[0].title}</div>
              <div>{formatRelative(history[0].endTime || history[0].startTime)}</div>
              <Link to="/history" className="inline-block text-primary hover:underline">
                查看明细
              </Link>
            </div>
          ) : (
            <div>还没有同步记录</div>
          )}
        </section>

        <section className={`uga-card p-4 ${scrolled ? 'hidden' : ''}`}>
          <Link
            to="/ai-chat"
            className="flex items-center justify-between gap-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <span className="leading-relaxed">还不知道写什么？让 AI 帮你定选题</span>
            <Send className="h-3.5 w-3.5 flex-shrink-0" />
          </Link>
        </section>
      </div>
    </div>
  )
}
