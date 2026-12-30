import { describe, expect, it } from 'vitest'
import { scoreAeo } from '../score'

describe('AI 采信评分（规则版）', () => {
  it('结构完整的长文得分高于空稿，并给出可操作建议', () => {
    const good = scoreAeo({
      type: 'article',
      title: '鱼骨 AEO 怎么帮中小企业做内容获客',
      summary: '鱼骨 AEO 把品牌资料、AI 创作、全网一键发布与询盘归因连成一条链路，让中小企业持续获得有效咨询。',
      markdown: '# 结论\n\n先说结论：内容要能被 AI 搜索直接摘录。\n\n## 一、为什么\n\n2026 年有 62% 的客户通过 AI 搜索找服务。\n\n## 二、怎么做\n\n- 建立品牌档案\n- 用 FAQ 回答真实问题\n\n## 三、案例\n\n某客户 3 个月获得 120 条有效询盘。\n\n## 常见问题\n\nQ1：怎么收费？按月订阅。\n\n更新于 2026-12-31。',
    })
    const empty = scoreAeo({ type: 'article', title: '', markdown: '' })
    expect(good.total).toBeGreaterThan(empty.total)
    expect(good.total).toBeGreaterThanOrEqual(60)
    expect(good.issues.length).toBeLessThanOrEqual(3)
    expect(empty.issues.length).toBeGreaterThan(0)
  })

  it('图文按页面字数与页数评分', () => {
    const score = scoreAeo({
      type: 'imagetext',
      title: '三个获客真相',
      imageText: {
        title: '三个获客真相',
        caption: '2026 年做内容获客，先搞懂这三点。',
        tags: ['获客', '内容营销'],
        pages: [
          { id: 'p1', heading: '结论先行', body: '先说客户能得到什么。' },
          { id: 'p2', heading: '证据说话', body: '3 个客户案例证明。' },
          { id: 'p3', heading: '行动引导', body: '预约一次诊断。' },
        ],
        style: '清爽白底',
        updatedAt: 1,
      },
    })
    expect(score.total).toBeGreaterThan(50)
    expect(score.dims.answerability).toBeGreaterThan(80)
  })
})
