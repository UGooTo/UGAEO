import 'fake-indexeddb/auto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildTrackingCode, createProject } from '@ugaeo/core'
import { deleteDbForTests } from '../src/lib/db/db'
import { saveTouch } from '../src/lib/db/metrics'
import { saveProject } from '../src/lib/content/project-service'
import { listLeads } from '../src/lib/db/leads'
import { extractLead, patchLead } from '../src/lib/attribution/lead-ai'

afterAll(async () => {
  await deleteDbForTests()
})

beforeEach(async () => {
  await deleteDbForTests()
  vi.mocked(chrome.runtime.sendMessage).mockReset()
})

describe('线索抽取与落库', () => {
  it('无 AI 时按原文保存，文本里的归因码精确归到项目', async () => {
    const project = createProject({ type: 'article', title: '鱼骨 AEO 内容获客指南' })
    await saveProject(project)
    const code = buildTrackingCode(project.id, 'zhihu')
    await saveTouch({ id: `t-${project.id}`, projectId: project.id, platform: 'zhihu', code, at: 1000 })

    const out = await extractLead({ text: `看到文章来的 #${code} 想了解报价`, platform: 'zhihu', useAI: false, now: 2000 })
    expect(out.ok).toBe(true)
    expect(out.aiUsed).toBe(false)
    expect(out.lead?.attribution).toMatchObject({ method: 'exact', confidence: 'high' })
    expect(out.lead?.projectId).toBe(project.id)
    expect(out.lead?.stage).toBe('new')
    const stored = await listLeads()
    expect(stored).toHaveLength(1)
  })

  it('AI 返回联系方式后解析并去重，同一手机号第二次返回已有线索', async () => {
    vi.mocked(chrome.runtime.sendMessage).mockResolvedValue({
      ok: true,
      data: {
        intent: '咨询企业版报价',
        summary: '想要企业版报价',
        product: '鱼骨 AEO',
        urgency: 'high',
        contact: { name: '王先生', phone: '138 0000 0000' },
        stage: 'new',
      },
    })
    const first = await extractLead({ text: '想了解企业版价格，电话 138 0000 0000', platform: 'zhihu', useAI: true, now: 3000 })
    expect(first.ok).toBe(true)
    expect(first.aiUsed).toBe(true)
    expect(first.lead?.contact?.phone).toBe('13800000000')
    expect(first.lead?.dedupeHash).toMatch(/^p:/)
    expect(first.lead?.attribution.method).toBe('unknown')

    const second = await extractLead({ text: '又发了一遍 13800000000', platform: 'zhihu', useAI: true, now: 4000 })
    expect(second.duplicate?.id).toBe(first.lead?.id)
    expect(await listLeads()).toHaveLength(1)
  })

  it('空文本直接报错；AI 失败时降级保存原文', async () => {
    expect((await extractLead({ text: '   ' })).ok).toBe(false)
    vi.mocked(chrome.runtime.sendMessage).mockRejectedValueOnce(new Error('no key'))
    const out = await extractLead({ text: '你们支持私有化部署吗', platform: 'douyin', useAI: true, now: 5000 })
    expect(out.ok).toBe(true)
    expect(out.aiUsed).toBe(false)
    expect(out.lead?.text).toContain('私有化部署')
  })

  it('改状态与人工改归属会写入人工高置信标记', async () => {
    const project = createProject({ type: 'article', title: '私有化部署方案' })
    await saveProject(project)
    const created = await extractLead({ text: '想了解私有化部署', useAI: false, now: 6000 })
    const updated = await patchLead(created.lead!.id, { stage: 'won', amount: 20000, projectId: project.id })
    expect(updated?.stage).toBe('won')
    expect(updated?.amount).toBe(20000)
    expect(updated?.attribution).toMatchObject({ method: 'manual', confidence: 'high' })
    const cleared = await patchLead(created.lead!.id, { projectId: undefined })
    expect(cleared?.projectId).toBeUndefined()
    expect(cleared?.attribution.method).toBe('unknown')
  })
})
