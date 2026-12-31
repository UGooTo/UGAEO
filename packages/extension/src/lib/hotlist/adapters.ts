/**
 * 扩展直连热榜源（HotService 第 ③ 层）
 *
 * 微博 / 抖音接口需要 Referer：浏览器 fetch 不能自带，由会话级 DNR 规则补齐；
 * DNR 不可用或直连失败时自动退到 60s 备用源。其余四家公开 JSON 可直接请求。
 */
import {
  parse60s,
  parseBaidu,
  parseBilibili,
  parseDouyin,
  parseToutiao,
  parseWeibo,
  parseZhihu,
  type HotItem,
  type HotPlatformId,
} from '@ugaeo/core'

export interface DirectSource {
  id: string
  url: string
  parse: (payload: unknown, limit?: number) => HotItem[]
}

export const DIRECT_SOURCES: Record<HotPlatformId, DirectSource[]> = {
  weibo: [
    { id: 'weibo-ajax', url: 'https://weibo.com/ajax/side/hotSearch', parse: parseWeibo },
    { id: 'weibo-60s', url: 'https://60s.viki.moe/v2/weibo', parse: parse60s },
  ],
  douyin: [
    {
      id: 'douyin-web',
      url: 'https://www.douyin.com/aweme/v1/web/hot/search/list/?device_platform=webapp&aid=6383&channel=channel_pc_web&detail_list=1',
      parse: parseDouyin,
    },
    { id: 'douyin-60s', url: 'https://60s.viki.moe/v2/douyin', parse: parse60s },
  ],
  zhihu: [
    { id: 'zhihu-api', url: 'https://api.zhihu.com/topstory/hot-list?limit=20', parse: parseZhihu },
    { id: 'zhihu-60s', url: 'https://60s.viki.moe/v2/zhihu', parse: parse60s },
  ],
  bilibili: [
    {
      id: 'bilibili-search',
      url: 'https://api.bilibili.com/x/web-interface/search/square?limit=20',
      parse: parseBilibili,
    },
  ],
  baidu: [
    { id: 'baidu-board', url: 'https://top.baidu.com/api/board?platform=wise&tab=realtime', parse: parseBaidu },
  ],
  toutiao: [
    { id: 'toutiao-hot', url: 'https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc', parse: parseToutiao },
  ],
}

/** 会话级 DNR 规则：只对下面两个精确接口补 Referer，用完由浏览器会话自动清理 */
export const HOTLIST_HEADER_RULE_IDS = [9301, 9302]

export function hotlistHeaderRules(): Array<Record<string, unknown>> {
  return [
    {
      id: HOTLIST_HEADER_RULE_IDS[0],
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'Referer', operation: 'set', value: 'https://weibo.com/' }],
      },
      condition: { urlFilter: '||weibo.com/ajax/side/hotSearch', resourceTypes: ['xmlhttprequest'] },
    },
    {
      id: HOTLIST_HEADER_RULE_IDS[1],
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'Referer', operation: 'set', value: 'https://www.douyin.com/' }],
      },
      condition: {
        urlFilter: '||www.douyin.com/aweme/v1/web/hot/search/list/',
        resourceTypes: ['xmlhttprequest'],
      },
    },
  ]
}

let headerRulesReady: Promise<void> | null = null

export function ensureHotlistHeaderRules(): Promise<void> {
  if (headerRulesReady) return headerRulesReady
  headerRulesReady = (async () => {
    try {
      const dnr = (
        globalThis as {
          chrome?: { declarativeNetRequest?: { updateSessionRules?: (options: unknown) => Promise<void> } }
        }
      ).chrome?.declarativeNetRequest
      if (!dnr?.updateSessionRules) return
      await dnr.updateSessionRules({
        removeRuleIds: HOTLIST_HEADER_RULE_IDS,
        addRules: hotlistHeaderRules(),
      })
    } catch {
      // 测试环境或 DNR 不可用：直连 weibo / douyin 失败后自动退到 60s 备用源
    }
  })()
  return headerRulesReady
}

/** 仅测试用：重置规则注册缓存 */
export function resetHotlistHeaderRulesForTests(): void {
  headerRulesReady = null
}
