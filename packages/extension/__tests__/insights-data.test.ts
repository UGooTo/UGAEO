/**
 * 效果档案的落库逻辑
 *
 * 重点：
 * 1. 只有「成功 + 有链接」的平台入账；草稿/编辑器地址要标出来但不计入效果；
 * 2. 同一次同步重复写入不会产生重复目标；
 * 3. 快照写入同时维护 latest 与 trend，且 trend 有上限；
 * 4. 清空示例数据时，挂在示例内容上的询盘一起清掉，真实数据不受影响。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addInquiry,
  clearDemo,
  loadInquiries,
  loadPerf,
  recordPublish,
  removeInquiry,
  updateInquiry,
  upsertSnapshot,
} from '../src/lib/insights/storage'
import { classifyUrl } from '../src/lib/insights/detect'
import { buildDemoInquiries, buildDemoPerf } from '../src/lib/insights/demo'

beforeEach(async () => {
  await chrome.storage.local.remove(['contentPerf', 'inquiries', 'reviewRounds'])
})

describe('链接分类', () => {
  it('草稿标记优先', () => {
    expect(classifyUrl('https://a.com/post/1', true)).toBe('draft')
  })
  it('编辑器 / 草稿地址不算已发布', () => {
    expect(classifyUrl('https://mp.toutiao.com/profile_v4/graphic/publish')).toBe('editor')
    expect(classifyUrl('https://juejin.cn/editor/drafts/123')).toBe('draft')
    expect(classifyUrl('https://blog.csdn.net/u/article/details/1')).toBe('published')
  })
  it('没有链接视为编辑器', () => {
    expect(classifyUrl(undefined)).toBe('editor')
  })
})

describe('发布入账', () => {
  it('只收成功且有链接的平台', async () => {
    const record = await recordPublish({
      syncId: 's1',
      title: '测试文章',
      results: [
        { platform: 'juejin', success: true, postUrl: 'https://juejin.cn/post/1', timestamp: 1 },
        { platform: 'csdn', success: false, postUrl: 'https://blog.csdn.net/x', timestamp: 2 },
        { platform: 'zhihu', success: true, timestamp: 3 },
      ],
    })
    expect(record?.targets).toHaveLength(1)
    expect(record?.targets[0].platform).toBe('juejin')
    expect(record?.targets[0].urlKind).toBe('published')
    expect(record?.targets[0].code).toHaveLength(6)
  })

  it('全部失败时不建空档案', async () => {
    const record = await recordPublish({
      syncId: 's2',
      title: '全失败',
      results: [{ platform: 'juejin', success: false, timestamp: 1 }],
    })
    expect(record).toBeNull()
    expect(await loadPerf()).toHaveLength(0)
  })

  it('重复写入同一次同步不会重复目标', async () => {
    const results = [
      { platform: 'juejin', success: true, postUrl: 'https://juejin.cn/post/1', timestamp: 1 },
      { platform: 'csdn', success: true, postUrl: 'https://blog.csdn.net/u/article/details/9', timestamp: 1 },
    ]
    await recordPublish({ syncId: 's3', title: '重复', results })
    await recordPublish({ syncId: 's3', title: '重复', results })
    const perf = await loadPerf()
    expect(perf).toHaveLength(1)
    expect(perf[0].targets).toHaveLength(2)
  })

  it('草稿地址入档但标为 draft', async () => {
    const record = await recordPublish({
      syncId: 's4',
      title: '草稿',
      results: [{ platform: 'baijiahao', success: true, postUrl: 'https://baijiahao.baidu.com/builder/editor?draft=1', draftOnly: true, timestamp: 1 }],
    })
    expect(record?.targets[0].urlKind).toBe('draft')
  })
})

describe('指标快照', () => {
  it('写入后 latest 是最新值，trend 按时间累加', async () => {
    await recordPublish({
      syncId: 's5',
      title: '快照',
      results: [{ platform: 'juejin', success: true, postUrl: 'https://juejin.cn/post/5', timestamp: 1 }],
    })
    await upsertSnapshot('s5', 'juejin', { at: 100, views: 10, source: 'manual' })
    await upsertSnapshot('s5', 'juejin', { at: 200, views: 25, likes: 2, source: 'api' })

    const [record] = await loadPerf()
    expect(record.latest.juejin.views).toBe(25)
    expect(record.latest.juejin.source).toBe('api')
    expect(record.trend.juejin.map(s => s.views)).toEqual([10, 25])
  })

  it('不存在的档案不会凭空创建', async () => {
    await upsertSnapshot('nope', 'juejin', { at: 1, views: 1, source: 'manual' })
    expect(await loadPerf()).toHaveLength(0)
  })
})

describe('询盘', () => {
  it('新增、改阶段、删除', async () => {
    const created = await addInquiry({
      contentId: 's1',
      platform: 'juejin',
      channel: 'dm',
      text: '想问报价',
    })
    expect(created.stage).toBe('new')
    expect((await loadInquiries())[0].text).toBe('想问报价')

    await updateInquiry(created.id, { stage: 'won', amount: 2000 })
    const after = (await loadInquiries())[0]
    expect(after.stage).toBe('won')
    expect(after.amount).toBe(2000)

    await removeInquiry(created.id)
    expect(await loadInquiries()).toHaveLength(0)
  })
})

describe('示例数据', () => {
  it('清空示例时连带清掉挂在示例内容上的询盘', async () => {
    await chrome.storage.local.set({ contentPerf: buildDemoPerf(), inquiries: buildDemoInquiries() })
    expect((await loadPerf()).length).toBeGreaterThan(0)

    await addInquiry({ contentId: 'real_1', channel: 'form', text: '真实询盘' })
    await clearDemo()

    const perf = await loadPerf()
    const inquiries = await loadInquiries()
    expect(perf).toHaveLength(0)
    expect(inquiries).toHaveLength(1)
    expect(inquiries[0].text).toBe('真实询盘')
  })
})
