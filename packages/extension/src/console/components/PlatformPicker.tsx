import { ExternalLink, LogIn, Check, Lock, Video } from 'lucide-react'
import { isLocalToolPlatform, listRegistryPlatforms, listVideoPlatforms } from '@ugaeo/core'
import { useConsoleStore } from '../lib/store'
import { AuthPill, PlatformIcon, PublishCapability } from './PlatformBadge'
import {
  canAutoPublish,
  isAIPublishable,
  isPlatformUsable,
  isPublishable,
  splitPlatformsByMode,
} from '../lib/publish-flow'

/**
 * 平台选择器
 *
 * 两种模式看到的平台不一样，这是两个页签「行为不同」的第一层体现：
 * - 存为草稿：**全部平台**（31 个）都能收草稿，未登录的标出来，同步前先登录
 * - 立即发布：已登录 + 能自动发布（可直发 + AI 自动发布）的平台可选，
 *   第三层「词条平台」锁住 —— 它们没有文章编辑器，只能人工填写
 */
export function PlatformPicker() {
  const {
    platforms,
    selectedPlatforms,
    togglePlatform,
    openPlatform,
    loadingPlatforms,
    publishMode,
    setSelected,
    setNotice,
  } = useConsoleStore()

  const { selectable, locked } = splitPlatformsByMode(platforms, publishMode)
  const isPublishMode = publishMode === 'publish'
  // 发布模式下把「能自动发布」的两层拆开展示：可直发 / AI 自动发布
  const directCount = selectable.filter(isPublishable).length
  const aiCount = selectable.filter(isAIPublishable).length
  // 待检测的平台不列进「未登录」提示：它们不是没登录，只是还没测
  const unauthed = isPublishMode
    ? platforms.filter(
        platform =>
          !isPlatformUsable(platform) &&
          !isLocalToolPlatform(platform.id) &&
          canAutoPublish(platform)
      )
    : []

  /**
   * 目录里登记了、但还没有适配器的平台
   *
   * 视频的放「视频发布」栏目，其余（一点号 / 大鱼号 / 快传号 / 得物 / 皮皮虾）挂在
   * 目标平台下面的「待接入」条里 —— 让规划口径在发布页也看得见，但不给勾选，
   * 免得勾了之后同步直接失败。
   */
  const registryPlatforms = listRegistryPlatforms()
  const registryNonVideo = registryPlatforms.filter(p => p.contentType !== 'video')
  const videoPlatforms = listVideoPlatforms()

  const openBackend = (url?: string) => {
    if (!url) {
      setNotice({ kind: 'info', text: '这个平台还没有登记后台地址，请到平台官网搜索创作者中心' })
      return
    }
    chrome.tabs.create({ url }).catch(() => {})
  }
  if (!platforms.length) {
    return (
      <div className="uga-card p-6 text-sm text-muted-foreground">
        {loadingPlatforms ? '正在检测平台登录状态…' : '没有可用平台，请打开扩展弹窗完成初始化。'}
      </div>
    )
  }

  const selectAllSelectable = () => {
    setSelected(selectable.map(platform => platform.id))
  }

  return (
    <div className="space-y-4">
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-medium">
            {isPublishMode ? '可自动发布的平台' : '全部平台'}
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">{selectable.length} 个</span>
            {isPublishMode && (
              <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                可直发 {directCount} · AI 自动发布 {aiCount}
              </span>
            )}
          </h3>
          <div className="flex gap-1">
            <button className="uga-btn-ghost px-2 py-1 text-xs" onClick={selectAllSelectable}>
              全选
            </button>
            <button
              className="uga-btn-ghost px-2 py-1 text-xs"
              onClick={() => useConsoleStore.getState().deselectAll()}
            >
              清空
            </button>
          </div>
        </div>

        {selectable.length === 0 ? (
          <div className="uga-card p-5 text-sm text-muted-foreground">
            {isPublishMode ? (
              <>
                还没有可自动发布的平台。去「<span className="text-foreground">账号</span>」页登录知乎、掘金、CSDN
                这类平台（可直发 + AI 自动发布共 25 个），或者切到「存为草稿」用全部平台。
              </>
            ) : (
              <>没有读取到平台列表，请打开扩展弹窗刷新一次再回来。</>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
            {selectable.map(platform => {
              const checked = selectedPlatforms.includes(platform.id)
              return (
                <button
                  key={platform.id}
                  onClick={() => togglePlatform(platform.id)}
                  title={platform.name}
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    checked ? 'border-primary/60 bg-primary/5' : 'bg-card hover:bg-muted/50'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border ${
                      checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border'
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                  <PlatformIcon platformId={platform.id} icon={platform.icon} name={platform.name} />
                  <span className="min-w-0 flex-1">
                    {/* 名称独占一行：字号抬到 15 后，和徽标挤一行会把「微信公众号」截成「微信…」 */}
                    <span className="block truncate text-sm">{platform.name}</span>
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span
                        className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground"
                        title={
                          platform.sourceType === 'cms'
                            ? platform.homepage
                            : platform.isAuthenticated
                              ? '已登录'
                              : platform.needsProbe
                                ? '登录态存在服务端 Session，发布时会开页确认'
                                : '未登录，同步前请先在浏览器登录该平台'
                        }
                      >
                        {platform.username ||
                          (platform.sourceType === 'cms'
                            ? platform.homepage
                            : platform.isAuthenticated
                              ? '已登录'
                              : platform.needsProbe
                                ? '待检测'
                                : '未登录')}
                      </span>
                      <PublishCapability platform={platform} compact />
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {registryNonVideo.length > 0 && (
          <div className="mt-2.5 rounded-lg border border-dashed bg-muted/20 px-3 py-2">
            <p className="mb-1.5 text-[11px] text-muted-foreground">
              待接入 · 仅登记 {registryNonVideo.length} 个
              <span className="ml-1 text-muted-foreground/70">还没有适配器，只能去平台后台手动发</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {registryNonVideo.map(entry => (
                <button
                  key={entry.id}
                  onClick={() => openBackend(entry.siteUrl)}
                  title={entry.note || '打开平台后台'}
                  className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  {entry.name}
                  <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 视频发布：与目标平台会有重叠（小红书 / 哔哩哔哩），这里单列，避免误以为能一键发视频 */}
      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-medium">
            <Video className="h-4 w-4 text-muted-foreground" />
            视频发布
            <span className="text-xs font-normal text-muted-foreground">{videoPlatforms.length} 个</span>
          </h3>
          <span className="text-[11px] text-muted-foreground">当前版本只做登记与跳转，不代上传</span>
        </div>
        <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
          {videoPlatforms.map(entry => (
            <button
              key={entry.id}
              onClick={() => openBackend(entry.siteUrl)}
              title={entry.note || '打开平台后台'}
              className="flex items-center gap-2.5 rounded-lg border border-dashed bg-muted/20 px-3 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-muted/40"
            >
              <PlatformIcon platformId={entry.id} icon="" name={entry.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-muted-foreground">{entry.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground/70">
                  {entry.adapted ? '图文已接 · 视频未接' : '无适配 · 仅登记'}
                </span>
              </span>
              <ExternalLink className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground/60" />
            </button>
          ))}
        </div>
      </section>

      {isPublishMode && locked.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-medium">
            词条平台 · 只能存草稿
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">{locked.length} 个</span>
          </h3>
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
            {locked.map(platform => (
              <div
                key={platform.id}
                className="flex cursor-help items-start gap-2.5 rounded-lg border border-dashed bg-muted/30 px-3 py-2.5"
                title={platform.name}
                onClick={() =>
                  setNotice({
                    kind: 'info',
                    text: `${platform.name} 没有文章编辑器（词条 / 投稿 / 表单）：切到「存为草稿」同步，再人工填写提交`,
                  })
                }
              >
                <Lock className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground/60" />
                <PlatformIcon platformId={platform.id} icon={platform.icon} name={platform.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-muted-foreground">{platform.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground/70">
                      没有文章编辑器
                    </span>
                    <PublishCapability platform={platform} compact />
                  </span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {unauthed.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-medium">
            未登录
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">{unauthed.length} 个</span>
          </h3>
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
            {unauthed.map(platform => (
              <div
                key={platform.id}
                className="flex items-start gap-2.5 rounded-lg border border-dashed px-3 py-2.5"
                title={platform.name}
              >
                <PlatformIcon platformId={platform.id} icon={platform.icon} name={platform.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-muted-foreground">{platform.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground/70">
                      未检测到登录态
                    </span>
                    <button
                      className="uga-btn-ghost flex-shrink-0 px-2 py-1 text-xs"
                      onClick={() => openPlatform(platform)}
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      去登录
                    </button>
                  </span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

export { AuthPill }
