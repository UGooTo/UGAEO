/**
 * 官方 API 站点地址
 *
 * 一处定义、三处复用（控制台设置弹窗 / 侧边栏 AI 卡片 / 扩展弹窗）。
 * 「去哪儿申请 Key」是这个产品最容易卡住的一步，所以开 AI 时直接把人送过去。
 */

/** 站点首页：卡片点击跳这里 */
export const OFFICIAL_SITE_URL = 'https://api.ugooto-ai.com'

/** 取 Key 的具体页面：开 AI 时自动打开 */
export const OFFICIAL_TOKEN_URL = 'https://api.ugooto-ai.com/console/token'

/** 新标签打开（扩展环境优先用 tabs API，普通网页环境退回 window.open） */
export function openOfficialSite(url: string = OFFICIAL_SITE_URL): void {
  try {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      chrome.tabs.create({ url, active: true })?.catch?.(() => {})
      return
    }
  } catch {
    /* 落到下面的兜底 */
  }
  try {
    window.open(url, '_blank', 'noopener,noreferrer')
  } catch {
    /* 弹窗被拦就算了，不能影响开关本身的状态 */
  }
}

/** 开启 AI 时调用：把用户带到官方取 Key 页面 */
export function openOfficialTokenPage(): void {
  openOfficialSite(OFFICIAL_TOKEN_URL)
}
