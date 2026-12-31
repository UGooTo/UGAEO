import { describe, expect, it } from 'vitest'
import { buildPackage, inspectPackage } from '../archive'

describe('.ugaeo 包 v5.1：选题库与我的模板 section', () => {
  it('topics 往返保留，manifest 记录数量，旧包缺省不报错', async () => {
    const sections = {
      topics: {
        ideas: [
          {
            id: 'topic-1',
            title: 'AI 获客的三个低成本入口',
            source: 'manual' as const,
            status: 'todo' as const,
            createdAt: 1,
            updatedAt: 2,
          },
        ],
        templates: [
          {
            id: 'mine-1',
            kind: 'structure' as const,
            name: '三段式清单',
            formula: '痛点 → 3 个要点 → CTA',
            platforms: [],
            source: 'mine' as const,
            createdAt: 3,
            updatedAt: 4,
          },
        ],
      },
    }
    const { bytes, manifest } = await buildPackage({ sections, appVersion: '2.12.0', now: 100 })
    expect(manifest.sections.topics).toBe(2)
    const inspected = await inspectPackage(bytes)
    expect(inspected.sections.topics?.ideas?.[0].title).toBe('AI 获客的三个低成本入口')
    expect(inspected.sections.topics?.templates?.[0].name).toBe('三段式清单')

    // 旧包（无 topics）仍可构建，manifest 的 topics 为 0
    const legacy = await buildPackage({
      sections: { playbook: { items: [], policies: [] } },
      appVersion: '2.12.0',
      now: 100,
    })
    expect(legacy.manifest.sections.topics).toBe(0)
    const inspectedLegacy = await inspectPackage(legacy.bytes)
    expect(inspectedLegacy.sections.topics).toBeUndefined()
  })
})
