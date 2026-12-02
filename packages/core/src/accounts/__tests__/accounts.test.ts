import { describe, expect, it } from 'vitest'
import {
  buildAccountActivity,
  buildAccountLog,
  buildCategoryCounts,
  buildTierCounts,
  filterAccounts,
  isAccountPending,
  resolveAccountCategory,
  resolveCapabilityTier,
  sortAccounts,
  type FilterableAccount,
} from '../view'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date('2026-12-03T10:00:00+08:00').getTime()

function account(patch: Partial<FilterableAccount> & { id: string }): FilterableAccount {
  return { name: patch.id, isAuthenticated: false, ...patch }
}

describe('形态分类', () => {
  it('普通平台按 profile 的 kind 分类', () => {
    expect(resolveAccountCategory({ id: 'zhihu' })).toBe('graphic')
    expect(resolveAccountCategory({ id: 'weibo' })).toBe('news')
  })

  it('noEditor 的平台归到词条与问答，即便 profile 写的是 graphic', () => {
    expect(resolveAccountCategory({ id: 'baiduzhidao', noEditor: true })).toBe('manual')
    expect(resolveAccountCategory({ id: 'zhihu', noEditor: true })).toBe('manual')
  })

  it('本地导出工具单独一类，不算平台账号', () => {
    expect(resolveAccountCategory({ id: 'zip-download' })).toBe('tool')
  })
})

describe('能力档位', () => {
  it('声明 publish 的是 L1，只声明 draft 的是 L2，无编辑器的是 L3', () => {
    expect(resolveCapabilityTier({ id: 'x-a', capabilities: ['publish'] })).toBe('L1')
    expect(resolveCapabilityTier({ id: 'x-b', capabilities: ['draft'] })).toBe('L2')
    expect(resolveCapabilityTier({ id: 'x-c', noEditor: true })).toBe('L3')
  })

  it('三层计数与总数一致', () => {
    const counts = buildTierCounts([
      { id: 'a', capabilities: ['publish'] },
      { id: 'b', capabilities: ['draft'] },
      { id: 'c', noEditor: true },
      { id: 'd', capabilities: ['draft'] },
    ])
    expect(counts).toEqual({ all: 4, L1: 1, L2: 2, L3: 1, L4: 0 })
  })
})

describe('活跃度', () => {
  const history = [
    { startTime: NOW - 60_000, title: '今天成功的', results: [{ platform: 'zhihu', success: true }] },
    { startTime: NOW - 2 * DAY, title: '两天前失败的', results: [{ platform: 'zhihu', success: false, error: '超时' }] },
    { startTime: NOW - 3 * DAY, title: '三天前成功的', results: [{ platform: 'zhihu', success: true }] },
    { startTime: NOW - 8 * DAY, title: '八天前成功的', results: [{ platform: 'zhihu', success: true }] },
    { startTime: NOW - 30_000, title: '同批另一个平台', results: [{ platform: 'juejin', success: true }] },
  ]

  it('今日只数当天的成功，近 7 天不含第 8 天', () => {
    const a = buildAccountActivity(history, 'zhihu', NOW)
    expect(a.today).toBe(1)
    expect(a.week).toBe(2)
  })

  it('最近动作取时间最大的一条，不论成败', () => {
    const a = buildAccountActivity(history, 'zhihu', NOW)
    expect(a.lastAt).toBe(NOW - 60_000)
    expect(a.lastOk).toBe(true)
    expect(a.lastTitle).toBe('今天成功的')
  })

  it('同一次同步里没出现过的平台不算发过', () => {
    const a = buildAccountActivity(history, 'csdn', NOW)
    expect(a).toEqual({ today: 0, week: 0, lastAt: undefined, lastOk: undefined, lastTitle: undefined, lastError: undefined })
  })

  it('发布日志按时间倒序且可截断', () => {
    const logs = buildAccountLog(history, 'zhihu', 2)
    expect(logs).toHaveLength(2)
    expect(logs[0].title).toBe('今天成功的')
    expect(logs[1].title).toBe('两天前失败的')
    expect(logs[1].ok).toBe(false)
  })
})

describe('待处理判定', () => {
  const empty = { today: 0, week: 0 }

  it('待实测算待处理', () => {
    expect(isAccountPending({ id: 'a', isAuthenticated: false, needsProbe: true }, empty, NOW)).toBe(true)
  })

  it('已登录但带错误算待处理', () => {
    expect(isAccountPending({ id: 'a', isAuthenticated: true, error: 'Cookie 失效' }, empty, NOW)).toBe(true)
  })

  it('最近一次发布失败算待处理', () => {
    const a = { today: 0, week: 0, lastAt: NOW - DAY, lastOk: false }
    expect(isAccountPending({ id: 'a', isAuthenticated: true }, a, NOW)).toBe(true)
  })

  it('普通未登录不算待处理，避免数字天天爆红', () => {
    expect(isAccountPending({ id: 'a', isAuthenticated: false }, empty, NOW)).toBe(false)
  })

  it('七天前的失败不再算待处理', () => {
    const a = { today: 0, week: 0, lastAt: NOW - 8 * DAY, lastOk: false }
    expect(isAccountPending({ id: 'a', isAuthenticated: true }, a, NOW)).toBe(false)
  })
})

describe('筛选', () => {
  const list: FilterableAccount[] = [
    account({ id: 'zhihu', name: '知乎', isAuthenticated: true, capabilities: ['publish'] }),
    account({ id: 'juejin', name: '掘金', capabilities: ['draft'] }),
    account({ id: 'baiduzhidao', name: '百度知道', noEditor: true, authMode: 'public', isAuthenticated: true }),
    account({ id: 'zip-download', name: 'Markdown 导出' }),
  ]
  const noActivity = () => ({ today: 0, week: 0 })

  it('按形态筛', () => {
    expect(filterAccounts(list, { category: 'manual' }, noActivity).map(p => p.id)).toEqual(['baiduzhidao'])
    expect(filterAccounts(list, { category: 'tool' }, noActivity).map(p => p.id)).toEqual(['zip-download'])
  })

  it('按能力档位筛', () => {
    expect(filterAccounts(list, { tier: 'L1' }, noActivity).map(p => p.id)).toEqual(['zhihu'])
    expect(filterAccounts(list, { tier: 'L3' }, noActivity).map(p => p.id)).toEqual(['baiduzhidao'])
  })

  it('按登录态筛，public 与 authed 互不代替', () => {
    expect(filterAccounts(list, { auth: 'authed' }, noActivity).map(p => p.id)).toEqual(['zhihu', 'baiduzhidao'])
    expect(filterAccounts(list, { auth: 'public' }, noActivity).map(p => p.id)).toEqual(['baiduzhidao'])
    expect(filterAccounts(list, { auth: 'unauthed' }, noActivity).map(p => p.id)).toEqual(['juejin', 'zip-download'])
  })

  it('关键词匹配名称、用户名与 id', () => {
    expect(filterAccounts(list, { keyword: '掘' }, noActivity).map(p => p.id)).toEqual(['juejin'])
    expect(filterAccounts(list, { keyword: 'ZIP' }, noActivity).map(p => p.id)).toEqual(['zip-download'])
  })

  it('条件叠加时取交集', () => {
    const ids = filterAccounts(list, { category: 'manual', auth: 'public' }, noActivity).map(p => p.id)
    expect(ids).toEqual(['baiduzhidao'])
  })
})

describe('排序', () => {
  it('已登录在前、能力强的在前，词条平台不会顶到最上面', () => {
    const list: FilterableAccount[] = [
      account({ id: 'ithome', name: 'IT之家', noEditor: true, isAuthenticated: true }),
      account({ id: 'zhihu', name: '知乎', isAuthenticated: true, capabilities: ['publish'] }),
      account({ id: 'juejin', name: '掘金', isAuthenticated: true, capabilities: ['draft'] }),
      account({ id: 'csdn', name: 'CSDN', isAuthenticated: false, capabilities: ['publish'] }),
    ]
    expect(sortAccounts(list).map(p => p.id)).toEqual(['zhihu', 'juejin', 'ithome', 'csdn'])
  })
})

describe('目录计数', () => {
  it('四类加总等于 all，待处理单独统计', () => {
    const list: FilterableAccount[] = [
      account({ id: 'zhihu', isAuthenticated: true, capabilities: ['publish'] }),
      account({ id: 'weibo', isAuthenticated: true }),
      account({ id: 'ithome', noEditor: true, needsProbe: true }),
      account({ id: 'zip-download' }),
    ]
    const counts = buildCategoryCounts(list, () => ({ today: 0, week: 0 }), NOW)
    expect(counts.all).toBe(4)
    expect(counts.graphic + counts.news + counts.manual + counts.tool).toBe(4)
    expect(counts.pending).toBe(1)
  })
})
