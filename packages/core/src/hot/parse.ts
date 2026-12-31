/**
 * 六平台热榜响应解析（纯函数，扩展直连与 Cloudflare Worker 共用）
 *
 * 每个平台一个 parse*：输入原样 JSON，输出统一 HotItem[]（rank 重排、截 limit 条）。
 * 响应结构变了只会让该平台返回空数组，由上层降级到下一源 / 缓存，不影响其它平台。
 */
import type { HotItem } from './types'

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function trimZero(text: string): string {
  return text.replace(/\.0$/, '')
}

/** 热榜数值 → 「60万 / 1.2亿」紧凑文案；无法识别返回 undefined */
export function formatHeat(value: unknown): string | undefined {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n <= 0) return undefined
  if (n >= 100000000) return `${trimZero((n / 100000000).toFixed(1))}亿`
  if (n >= 10000) return `${trimZero((n / 10000).toFixed(1))}万`
  return String(Math.round(n))
}

/** 微博：weibo.com/ajax/side/hotSearch → data.realtime[] */
export function parseWeibo(payload: unknown, limit = 15): HotItem[] {
  const list = asArray(asRecord(asRecord(payload).data).realtime)
  const out: HotItem[] = []
  for (const raw of list) {
    const item = asRecord(raw)
    const title = asText(item.word) || asText(item.note)
    if (!title) continue
    // 商业推广条不带（label_name = 商）
    if (asText(item.label_name) === '商') continue
    const heat = formatHeat(item.num)
    const query = item.topic_flag ? `#${title}#` : title
    out.push({
      rank: out.length + 1,
      title,
      ...(heat ? { heat } : {}),
      url: `https://s.weibo.com/weibo?q=${encodeURIComponent(query)}`,
    })
    if (out.length >= limit) break
  }
  return out
}

/** 抖音：douyin.com/aweme/v1/web/hot/search/list → data.word_list[] */
export function parseDouyin(payload: unknown, limit = 15): HotItem[] {
  const data = asRecord(asRecord(payload).data)
  const list = asArray(data.word_list).length ? asArray(data.word_list) : asArray(data.trending_list)
  const out: HotItem[] = []
  for (const raw of list) {
    const item = asRecord(raw)
    const title = asText(item.word) || asText(item.sentence_word)
    if (!title) continue
    const heat = formatHeat(item.hot_value)
    out.push({
      rank: out.length + 1,
      title,
      ...(heat ? { heat } : {}),
      url: `https://www.douyin.com/search/${encodeURIComponent(title)}`,
    })
    if (out.length >= limit) break
  }
  return out
}

/** 知乎：api.zhihu.com/topstory/hot-list → data[].target.title + detail_text */
export function parseZhihu(payload: unknown, limit = 15): HotItem[] {
  const list = asArray(asRecord(payload).data)
  const out: HotItem[] = []
  for (const raw of list) {
    const item = asRecord(raw)
    const target = asRecord(item.target)
    const title = asText(target.title) || asText(item.title)
    if (!title) continue
    const heat = asText(item.detail_text) || undefined
    const cardId = asText(item.card_id)
    const qid = cardId.startsWith('Q_') ? cardId.slice(2) : ''
    let url = ''
    if (qid) url = `https://www.zhihu.com/question/${qid}`
    else if (asText(item.link)) url = asText(item.link)
    else if (asText(target.url)) url = asText(target.url).replace('api.zhihu.com/questions/', 'www.zhihu.com/question/')
    out.push({
      rank: out.length + 1,
      title,
      ...(heat ? { heat } : {}),
      ...(url ? { url } : {}),
    })
    if (out.length >= limit) break
  }
  return out
}

/** B站：api.bilibili.com/x/web-interface/search/square → data.trending.list[] */
export function parseBilibili(payload: unknown, limit = 15): HotItem[] {
  const body = asRecord(payload)
  if (body.code !== undefined && Number(body.code) !== 0) return []
  const list = asArray(asRecord(asRecord(body.data).trending).list)
  const out: HotItem[] = []
  for (const raw of list) {
    const item = asRecord(raw)
    const keyword = asText(item.keyword)
    const title = asText(item.show_name) || keyword
    if (!title) continue
    const heat = formatHeat(item.heat_score)
    out.push({
      rank: out.length + 1,
      title,
      ...(heat ? { heat } : {}),
      url: `https://search.bilibili.com/all?keyword=${encodeURIComponent(keyword || title)}`,
    })
    if (out.length >= limit) break
  }
  return out
}

/**
 * 60s API v3 榜单（微博 / 抖音 / 知乎 / B 站）：直接返回数组 [{ id?, title, url?, hotValue? }]
 * v2 将于 2027-07-01 停止服务，扩展直连与 Worker 的 60s 备用源统一走 v3。
 */
export function parse60sV3List(payload: unknown, limit = 15): HotItem[] {
  const list = Array.isArray(payload) ? payload : asArray(asRecord(payload).data)
  const out: HotItem[] = []
  const seen = new Set<string>()
  for (const raw of list) {
    const item = asRecord(raw)
    const title = asText(item.title)
    if (!title || seen.has(title)) continue
    seen.add(title)
    const url = asText(item.url)
    const desc = asText(item.hot_value_desc)
    const heat = formatHeat(item.hot ?? item.heat ?? item.hot_value ?? item.hotValue) || desc || undefined
    out.push({
      rank: out.length + 1,
      title,
      ...(heat ? { heat } : {}),
      ...(url ? { url } : {}),
    })
    if (out.length >= limit) break
  }
  return out
}

/** B 站 App 热搜：app.bilibili.com/x/v2/search/trending/ranking → data.list[]（position / keyword / show_name） */
export function parseBilibiliAppTrending(payload: unknown, limit = 15): HotItem[] {
  const body = asRecord(payload)
  if (body.code !== undefined && Number(body.code) !== 0) return []
  const list = asArray(asRecord(body.data).list)
  const out: HotItem[] = []
  const seen = new Set<string>()
  for (const raw of list) {
    const item = asRecord(raw)
    if (asText(item.is_commercial) === '1') continue
    const keyword = asText(item.keyword)
    const title = asText(item.show_name) || keyword
    if (!title || seen.has(title)) continue
    seen.add(title)
    const heat = formatHeat(item.heat_score)
    out.push({
      rank: out.length + 1,
      title,
      ...(heat ? { heat } : {}),
      url: `https://search.bilibili.com/all?keyword=${encodeURIComponent(keyword || title)}`,
    })
    if (out.length >= limit) break
  }
  return out
}

/**
 * B 站视频榜（popular / ranking）：data.list[] → HotItem[]
 * Cloudflare 边缘出口访问 search/square 可能被风控返回 HTTP 412，线上 Worker 改用视频榜兜底。
 */
export function parseBilibiliVideos(payload: unknown, limit = 15): HotItem[] {
  const body = asRecord(payload)
  if (body.code !== undefined && Number(body.code) !== 0) return []
  const list = asArray(asRecord(body.data).list)
  const out: HotItem[] = []
  const seen = new Set<string>()
  for (const raw of list) {
    const item = asRecord(raw)
    const title = asText(item.title)
    if (!title || seen.has(title)) continue
    seen.add(title)
    const heat = formatHeat(asRecord(item.stat).view)
    const bvid = asText(item.bvid)
    out.push({
      rank: out.length + 1,
      title,
      ...(heat ? { heat } : {}),
      ...(bvid ? { url: `https://www.bilibili.com/video/${bvid}` } : {}),
    })
    if (out.length >= limit) break
  }
  return out
}

/** 百度：top.baidu.com/api/board → data.cards[].content[].content[] */
export function parseBaidu(payload: unknown, limit = 15): HotItem[] {
  const cards = asArray(asRecord(asRecord(payload).data).cards)
  const out: HotItem[] = []
  const seen = new Set<string>()
  for (const card of cards) {
    for (const block of asArray(asRecord(card).content)) {
      for (const raw of asArray(asRecord(block).content)) {
        const item = asRecord(raw)
        const title = asText(item.word)
        if (!title || seen.has(title)) continue
        seen.add(title)
        const url = asText(item.url) || `https://www.baidu.com/s?wd=${encodeURIComponent(title)}`
        out.push({ rank: out.length + 1, title, url })
        if (out.length >= limit) return out
      }
    }
  }
  return out
}

/** 头条：toutiao.com/hot-event/hot-board → data[].Title / HotValue / Url */
export function parseToutiao(payload: unknown, limit = 15): HotItem[] {
  const list = asArray(asRecord(payload).data)
  const out: HotItem[] = []
  for (const raw of list) {
    const item = asRecord(raw)
    const title = asText(item.Title) || asText(item.title)
    if (!title) continue
    const heat = formatHeat(item.HotValue ?? item.hot_value)
    const url = asText(item.Url) || asText(item.url) || `https://www.toutiao.com/search/?keyword=${encodeURIComponent(title)}`
    out.push({
      rank: out.length + 1,
      title,
      ...(heat ? { heat } : {}),
      url,
    })
    if (out.length >= limit) break
  }
  return out
}

/** 60s 开源热榜兜底（微博 / 抖音 / 知乎的备用源）：data[] 含 title / hot_value_desc / link */
export function parse60s(payload: unknown, limit = 15): HotItem[] {
  const list = asArray(asRecord(payload).data)
  const out: HotItem[] = []
  for (const raw of list) {
    const item = asRecord(raw)
    const title = asText(item.title)
    if (!title) continue
    const heat = asText(item.hot_value_desc) || formatHeat(item.hot_value)
    const url = asText(item.link)
    out.push({
      rank: out.length + 1,
      title,
      ...(heat ? { heat } : {}),
      ...(url ? { url } : {}),
    })
    if (out.length >= limit) break
  }
  return out
}
