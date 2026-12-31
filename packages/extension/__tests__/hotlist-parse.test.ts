import { describe, expect, it } from 'vitest'
import {
  formatHeat,
  parse60s,
  parse60sV3List,
  parseBaidu,
  parseBilibili,
  parseBilibiliAppTrending,
  parseBilibiliVideos,
  parseDouyin,
  parseToutiao,
  parseWeibo,
  parseZhihu,
} from '@ugaeo/core'

describe('热榜解析 · 六平台', () => {
  it('formatHeat 格式化万 / 亿', () => {
    expect(formatHeat(117607)).toBe('11.8万')
    expect(formatHeat(590000)).toBe('59万')
    expect(formatHeat(100000000)).toBe('1亿')
    expect(formatHeat(9876)).toBe('9876')
    expect(formatHeat(0)).toBeUndefined()
  })

  it('微博：过滤商业推广，拼话题搜索链接', () => {
    const items = parseWeibo({
      ok: 1,
      data: {
        realtime: [
          { word: '2027新年贺词', num: 63000, topic_flag: 1, label_name: '' },
          { word: '广告位', num: 99999, topic_flag: 0, label_name: '商' },
          { word: '新年红包', num: 52000, topic_flag: 0, label_name: '' },
        ],
      },
    })
    expect(items).toEqual([
      { rank: 1, title: '2027新年贺词', heat: '6.3万', url: 'https://s.weibo.com/weibo?q=%232027%E6%96%B0%E5%B9%B4%E8%B4%BA%E8%AF%8D%23' },
      { rank: 2, title: '新年红包', heat: '5.2万', url: 'https://s.weibo.com/weibo?q=%E6%96%B0%E5%B9%B4%E7%BA%A2%E5%8C%85' },
    ])
  })

  it('抖音：word_list → 搜索链接 + 热度', () => {
    const items = parseDouyin({
      data: {
        word_list: [
          { word: '总台跨年晚会', hot_value: 11654383 },
          { word: '', hot_value: 1 },
          { word: '第二条', hot_value: 20000 },
        ],
      },
    })
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ rank: 1, title: '总台跨年晚会', heat: '1165.4万' })
    expect(items[0].url).toContain('douyin.com/search/')
    expect(items[1].rank).toBe(2)
  })

  it('知乎：card_id 转问题链接，detail_text 作热度', () => {
    const items = parseZhihu({
      data: [
        { card_id: 'Q_2122045653853409331', target: { title: '如何评价新年贺词？' }, detail_text: '1099 万热度' },
        { card_id: 'Q_1', target: { title: '第二问' } },
      ],
    })
    expect(items[0]).toEqual({
      rank: 1,
      title: '如何评价新年贺词？',
      heat: '1099 万热度',
      url: 'https://www.zhihu.com/question/2122045653853409331',
    })
    expect(items[1].heat).toBeUndefined()
  })

  it('B站：trending.list 解析，code 非 0 返回空', () => {
    const items = parseBilibili({
      code: 0,
      data: { trending: { list: [{ keyword: '新年贺词', show_name: '2027新年贺词', heat_score: 1541000 }] } },
    })
    expect(items[0]).toMatchObject({ rank: 1, title: '2027新年贺词', heat: '154.1万' })
    expect(items[0].url).toContain('search.bilibili.com')
    expect(parseBilibili({ code: -412, data: {} })).toEqual([])
  })

  it('60s v3 榜单：数组直接解析（hotValue / hot_value_desc 兼容），去重并截断', () => {
    const items = parse60sV3List([
      { id: '1', title: '微博第一', url: 'https://s.weibo.com/weibo?q=1' },
      { id: '2', title: '抖音热榜', hotValue: 11019240 },
      { id: '3', title: '微博第一', url: 'x' },
      { id: '4', title: '带描述热度', hot_value_desc: '10 万' },
      { id: '5', title: '第五条' },
    ])
    expect(items.map(item => item.title)).toEqual(['微博第一', '抖音热榜', '带描述热度', '第五条'])
    expect(items[0]).toMatchObject({ rank: 1, url: 'https://s.weibo.com/weibo?q=1' })
    expect(items[1]).toMatchObject({ rank: 2, heat: '1101.9万' })
    expect(items[2]).toMatchObject({ rank: 3, heat: '10 万' })
    expect(parse60sV3List({ not: 'array' })).toEqual([])
  })

  it('B站 App 热搜：data.list 解析，跳过商业条与重复标题', () => {
    const items = parseBilibiliAppTrending({
      code: 0,
      data: {
        list: [
          { position: 1, keyword: '2027新年贺词', show_name: '2027新年贺词', is_commercial: '0' },
          { position: 2, keyword: '商单', show_name: '商业推广', is_commercial: '1' },
          { position: 3, keyword: 'B站跨年晚会', show_name: 'B站跨年晚会全程回顾', is_commercial: '0' },
          { position: 4, keyword: '2027新年贺词', show_name: '2027新年贺词', is_commercial: '0' },
        ],
      },
    })
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ rank: 1, title: '2027新年贺词' })
    expect(items[0].url).toContain('search.bilibili.com')
    expect(items[1]).toMatchObject({ rank: 2, title: 'B站跨年晚会全程回顾' })
    expect(parseBilibiliAppTrending({ code: -412, data: {} })).toEqual([])
  })

  it('B站视频榜（popular / ranking）：data.list 解析，带 bvid 链接与播放热度，标题去重', () => {
    const items = parseBilibiliVideos({
      code: 0,
      data: {
        list: [
          { title: '“出生那年，我80岁”——《如果人生反着过》', bvid: 'BV1rv2rzpEYd', stat: { view: 1273866 } },
          { title: '“出生那年，我80岁”——《如果人生反着过》', bvid: 'BVdup', stat: { view: 99 } },
          { title: '', bvid: 'BVempty', stat: { view: 10 } },
          { title: 'Молчание', bvid: 'BV16J1fzYEg1', stat: { view: 3915926 } },
        ],
      },
    })
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      rank: 1,
      title: '“出生那年，我80岁”——《如果人生反着过》',
      heat: '127.4万',
      url: 'https://www.bilibili.com/video/BV1rv2rzpEYd',
    })
    expect(items[1]).toMatchObject({ rank: 2, title: 'Молчание', heat: '391.6万' })
    expect(parseBilibiliVideos({ code: 0, data: { list: [] } })).toEqual([])
    expect(parseBilibiliVideos({ code: -412, data: { list: [{ title: 'x' }] } })).toEqual([])
  })

  it('百度：cards[].content[].content[] 去重并保序', () => {
    const items = parseBaidu({
      success: true,
      data: {
        cards: [
          {
            content: [
              {
                content: [
                  { word: '2027新年贺词', url: 'https://m.baidu.com/s?word=a', isTop: true },
                  { word: '新年贺词金句来了', url: 'https://m.baidu.com/s?word=b' },
                  { word: '2027新年贺词', url: 'https://m.baidu.com/s?word=a' },
                ],
              },
            ],
          },
        ],
      },
    })
    expect(items.map(i => i.title)).toEqual(['2027新年贺词', '新年贺词金句来了'])
    expect(items[1].rank).toBe(2)
  })

  it('头条：Title / HotValue / Url，缺失 Url 时兜底搜索', () => {
    const items = parseToutiao({
      data: [
        { Title: '新年贺词金句来了', HotValue: 4336000, Url: 'https://www.toutiao.com/trending/1/' },
        { Title: '第二条' },
      ],
    })
    expect(items[0]).toMatchObject({ rank: 1, title: '新年贺词金句来了', heat: '433.6万' })
    expect(items[1].url).toContain('toutiao.com/search')
  })

  it('60s 备用源：hot_value_desc 或 hot_value', () => {
    const items = parse60s({
      data: [
        { title: '知乎问题', hot_value_desc: '1099 万热度', link: 'https://www.zhihu.com/question/1' },
        { title: '微博话题', hot_value: 117607 },
      ],
    })
    expect(items[0].heat).toBe('1099 万热度')
    expect(items[1].heat).toBe('11.8万')
  })

  it('异常结构返回空数组，不抛错', () => {
    for (const parse of [parseWeibo, parseDouyin, parseZhihu, parseBilibili, parseBilibiliVideos, parseBilibiliAppTrending, parse60s, parse60sV3List, parseBaidu, parseToutiao]) {
      expect(parse(null)).toEqual([])
      expect(parse({ data: 'oops' })).toEqual([])
      expect(parse({})).toEqual([])
    }
  })
})
