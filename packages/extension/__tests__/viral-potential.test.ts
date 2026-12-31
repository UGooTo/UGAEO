/**
 * 潜力自检（v5.2）：五维规则、等级、标题力、建议上限与边界
 */
import { describe, expect, it } from 'vitest'
import {
  POTENTIAL_WEIGHTS,
  checkPotential,
  levelOfScore,
  scoreTitleStrength,
  type PotentialHistoryItem,
  type PotentialInput,
} from '@ugaeo/core'

const NOW = 1_800_000_000_000

const BODY = `## 一、为什么你总是没选题

晚上十点，你还在改今天的标题。很多人做运营三年，还是每天临时找选题，写完就发，发完不看数据。

## 二、三个动作

- 第一，建一张选题表，把客户常问的问题先记下来
- 第二，每周复盘一次，留下阅读最高的三篇
- 第三，下一篇直接拆解自己的高表现结构

比如我们实测过，用清单体之后平均阅读提升了 40%，复盘一次就能看出问题。

## 三、常见问题

Q：没有历史数据怎么办？先写三篇，回填数据后再做自检。

## 四、结尾

你更怕没选题，还是更怕写不完？评论区告诉我，私信也可以。`

const HISTORY: PotentialHistoryItem[] = [
  { platform: 'zhihu', title: '如何用 AI 做选题', tags: ['AI', '选题'], views: 5200, leads: 2 },
  { platform: 'zhihu', title: '3 个方法把询盘从 3 条做到 18 条', tags: ['询盘', '运营'], views: 3800, leads: 1 },
  { platform: 'zhihu', title: '运营复盘清单', tags: ['复盘'], views: 1200, leads: 0 },
]

const FULL: PotentialInput = {
  title: '如何用 AI 做选题：3 个方法把运营询盘从 3 条做到 18 条',
  platform: 'zhihu',
  hot: { platform: 'zhihu', rank: 2, title: '如何用 AI 做选题', fetchedAt: NOW - 30 * 60 * 1000 },
  templateId: 'builtin-t4',
  templateName: '清单体',
  markdown: BODY,
  tags: ['AI', '选题'],
  history: HISTORY,
  now: NOW,
}

describe('潜力自检 · 标题力', () => {
  it('好标题（数字 + 结果 + 人群）明显高于标题党标题', () => {
    const good = scoreTitleStrength('3 个方法把运营询盘从 3 条做到 18 条')
    const bad = scoreTitleStrength('震惊！不看后悔的史上最强技巧！！')
    expect(good.score).toBeGreaterThan(bad.score)
    expect(good.warnings).toEqual([])
    expect(bad.warnings.join('')).toContain('标题党')
    expect(bad.suggestions.length).toBeGreaterThan(0)
  })

  it('空标题得 0 分并给出提示，不抛错', () => {
    const empty = scoreTitleStrength('   ')
    expect(empty.score).toBe(0)
    expect(empty.raw).toBe(0)
    expect(empty.warnings).toContain('还没有标题')
    expect(empty.suggestions.length).toBeGreaterThan(0)
  })

  it('0–100 之间且同输入同分', () => {
    const first = scoreTitleStrength(FULL.title!)
    const second = scoreTitleStrength(FULL.title!)
    expect(first.score).toBe(second.score)
    expect(first.score).toBeGreaterThanOrEqual(0)
    expect(first.score).toBeLessThanOrEqual(100)
    expect(first.raw).toBeLessThanOrEqual(POTENTIAL_WEIGHTS.title)
  })

  it('超长标题给出「压到 14–28 字」建议', () => {
    const long = scoreTitleStrength('这是一个特别特别长的标题用来测试标题长度规则是否会给出压缩建议以及会不会扣分的情况说明')
    expect(long.suggestions.join('')).toContain('14–28')
  })
})

describe('潜力自检 · 五维与等级', () => {
  it('五维不超过各自权重，总分等于五维之和且不超过 100', () => {
    const check = checkPotential(FULL)
    expect(check.dimensions.hot).toBeLessThanOrEqual(POTENTIAL_WEIGHTS.hot)
    expect(check.dimensions.platform).toBeLessThanOrEqual(POTENTIAL_WEIGHTS.platform)
    expect(check.dimensions.title).toBeLessThanOrEqual(POTENTIAL_WEIGHTS.title)
    expect(check.dimensions.structure).toBeLessThanOrEqual(POTENTIAL_WEIGHTS.structure)
    expect(check.dimensions.history).toBeLessThanOrEqual(POTENTIAL_WEIGHTS.history)
    const sum =
      check.dimensions.hot +
      check.dimensions.platform +
      check.dimensions.title +
      check.dimensions.structure +
      check.dimensions.history
    expect(check.score).toBe(Math.round(sum))
    expect(check.score).toBeLessThanOrEqual(100)
    expect(check.level).toBe(levelOfScore(check.score))
  })

  it('80 高 / 60 中 / 其余低', () => {
    expect(levelOfScore(100)).toBe('high')
    expect(levelOfScore(80)).toBe('high')
    expect(levelOfScore(79)).toBe('medium')
    expect(levelOfScore(60)).toBe('medium')
    expect(levelOfScore(59)).toBe('low')
    expect(levelOfScore(0)).toBe('low')
  })

  it('只有主题、什么上下文都没有也能给出自检，不出现 NaN / 负数', () => {
    const check = checkPotential({ title: '小团队怎么做内容复盘', now: NOW })
    expect(Number.isFinite(check.score)).toBe(true)
    expect(check.score).toBeGreaterThanOrEqual(0)
    expect(check.score).toBeLessThanOrEqual(100)
    expect(check.reasons.length).toBeLessThanOrEqual(4)
    expect(check.suggestions.length).toBeLessThanOrEqual(3)
    expect(check.summary.length).toBeGreaterThan(0)
    expect(check.dimensions.history).toBe(0)
    // 没有热点时给中性基准分，避免「不追热点就低分」
    expect(check.dimensions.hot).toBe(8)
  })

  it('理由最多 4 条、建议最多 3 条，且建议不重复', () => {
    const check = checkPotential({ title: '写点东西', now: NOW })
    expect(check.reasons.length).toBeLessThanOrEqual(4)
    expect(check.suggestions.length).toBeLessThanOrEqual(3)
    expect(new Set(check.suggestions.map(s => s.text)).size).toBe(check.suggestions.length)
    for (const suggestion of check.suggestions) {
      expect(suggestion.text.trim().length).toBeGreaterThan(0)
    }
  })

  it('同平台热点比跨平台热点得分高（跨平台还会多一条换平台提醒）', () => {
    const same = checkPotential({ title: FULL.title, platform: 'zhihu', hot: FULL.hot, now: NOW })
    const cross = checkPotential({ title: FULL.title, platform: 'weixin', hot: FULL.hot, now: NOW })
    expect(same.dimensions.hot).toBeGreaterThan(cross.dimensions.hot)
    expect(cross.suggestions.some(item => item.action === 'switch-platform')).toBe(true)
  })

  it('过期的热点会提示尽快发布', () => {
    const stale = checkPotential({
      title: FULL.title,
      platform: 'zhihu',
      hot: { platform: 'zhihu', rank: 2, title: '如何用 AI 做选题', fetchedAt: NOW - 20 * 3_600_000 },
      now: NOW,
    })
    expect(stale.suggestions.some(item => item.text.includes('时效在下降'))).toBe(true)
  })

  it('带模板时结构基准分高于不带模板，没有模板会建议套模板', () => {
    const withTemplate = checkPotential({ title: '怎么做内容复盘', templateId: 'builtin-t4', templateName: '清单体', now: NOW })
    const without = checkPotential({ title: '怎么做内容复盘', now: NOW })
    expect(withTemplate.dimensions.structure).toBeGreaterThan(without.dimensions.structure)
    expect(without.suggestions.some(item => item.action === 'use-template')).toBe(true)
  })

  it('完整成稿的结构分明显高于只有主题', () => {
    const draft = checkPotential({ title: FULL.title, markdown: BODY, platform: 'zhihu', now: NOW })
    const topicOnly = checkPotential({ title: FULL.title, platform: 'zhihu', now: NOW })
    expect(draft.dimensions.structure).toBeGreaterThan(topicOnly.dimensions.structure)
    expect(draft.dimensions.structure).toBeGreaterThanOrEqual(16)
    expect(draft.reasons.join('')).toMatch(/小节|列表|案例|行动引导/)
  })

  it('有大纲但还没成稿时按大纲评分', () => {
    const outline = checkPotential({
      title: '怎么做内容复盘',
      outline: ['为什么复盘没用', '三个动作', '常见问题', '结尾：评论区聊聊'],
      now: NOW,
    })
    expect(outline.dimensions.structure).toBeGreaterThan(checkPotential({ title: '怎么做内容复盘', now: NOW }).dimensions.structure)
    expect(outline.reasons.join('')).toContain('大纲')
  })

  it('有同平台历史 + 线索时历史维度 > 0；无历史记 0', () => {
    const withHistory = checkPotential({ ...FULL, history: HISTORY })
    const withoutHistory = checkPotential({ ...FULL, history: [] })
    expect(withHistory.dimensions.history).toBeGreaterThan(0)
    expect(withoutHistory.dimensions.history).toBe(0)
    expect(withHistory.reasons.join('')).toContain('线索')
    expect(withHistory.dimensions.history).toBeGreaterThan(withoutHistory.dimensions.history)
  })

  it('其它平台的历史不会给当前平台加分', () => {
    const other: PotentialHistoryItem[] = HISTORY.map(item => ({ ...item, platform: 'weixin' }))
    const cross = checkPotential({ ...FULL, history: other })
    expect(cross.dimensions.history).toBe(0)
  })

  it('相同输入两次自检结果一致（确定性）', () => {
    const first = checkPotential(FULL)
    const second = checkPotential(FULL)
    expect({ ...first, checkedAt: 0 }).toEqual({ ...second, checkedAt: 0 })
  })

  it('高分样本能拿到 high，且一句结论非空', () => {
    const check = checkPotential(FULL)
    expect(check.score).toBeGreaterThanOrEqual(80)
    expect(check.level).toBe('high')
    expect(check.summary.length).toBeGreaterThan(0)
  })
})
