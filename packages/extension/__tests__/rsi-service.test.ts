import 'fake-indexeddb/auto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createProject } from '@ugaeo/core'
import { deleteDbForTests } from '../src/lib/db/db'
import { saveProject } from '../src/lib/content/project-service'
import {
  activatePolicy,
  createCandidatePolicyFromItems,
  evaluatePromotion,
  getInjectionRules,
  guessPlatform,
  isPlaybookEnabled,
  listPlaybookItems,
  listPolicies,
  resetPlaybook,
  retirePolicy,
  saveCandidateFindings,
  setPlaybookEnabled,
  setPlaybookItemStatus,
} from '../src/lib/rsi/service'

afterAll(async () => {
  await deleteDbForTests()
})

beforeEach(async () => {
  await deleteDbForTests()
  await chrome.storage.local.remove('ugaeoPlaybookEnabled')
})

describe('经验库候选写入', () => {
  it('周复盘发现写成候选，重复文案不重复写入，并识别平台', async () => {
    expect(guessPlatform('知乎提问式标题带来更多询盘')).toBe('zhihu')
    expect(guessPlatform('短句更易被引用')).toBeUndefined()

    const created = await saveCandidateFindings(['知乎提问式标题带来更多询盘', '短句更易被引用', '知乎提问式标题带来更多询盘'], 1000)
    expect(created).toHaveLength(2)
    expect(created[0]).toMatchObject({ status: 'candidate', kind: 'platform', platform: 'zhihu' })
    expect(created[1]).toMatchObject({ status: 'candidate', kind: 'expression' })
    expect(await listPlaybookItems()).toHaveLength(2)

    const again = await saveCandidateFindings(['短句更易被引用'], 2000)
    expect(again).toHaveLength(0)
  })

  it('候选策略由条目生成，不改变注入内容直到启用', async () => {
    const project = createProject({ type: 'article', title: '测试' })
    await saveProject(project)
    const items = await saveCandidateFindings(['知乎提问式标题有效', '每条内容配 3 张卡片'], 1000)
    const policy = await createCandidatePolicyFromItems(items, '来自周复盘', 2000)
    expect(policy?.status).toBe('candidate')
    expect(policy?.rules).toEqual(['知乎提问式标题有效', '每条内容配 3 张卡片'])
    expect((await getInjectionRules()).policyRules).toEqual([])

    await activatePolicy(policy!.id, 3000)
    const rules = await getInjectionRules()
    expect(rules.policyRules).toEqual(['知乎提问式标题有效', '每条内容配 3 张卡片'])
    expect(rules.items).toEqual([])

    // 经验条目启用后才注入，且按平台过滤
    await setPlaybookItemStatus(items[0].id, 'active', 4000)
    expect((await getInjectionRules('zhihu')).items.map(i => i.id)).toContain(items[0].id)
    expect((await getInjectionRules('weixin')).items.map(i => i.id)).not.toContain(items[0].id)
  })

  it('新策略晋级时同范围旧 active 自动停用，可回滚', async () => {
    const items = await saveCandidateFindings(['规则 A'], 1000)
    const p1 = await createCandidatePolicyFromItems(items, undefined, 1000)
    await activatePolicy(p1!.id, 1100)
    const p2 = await createCandidatePolicyFromItems(await saveCandidateFindings(['规则 B'], 1200), undefined, 1300)
    await activatePolicy(p2!.id, 1400)

    const policies = await listPolicies()
    expect(policies.find(p => p.id === p1!.id)?.status).toBe('retired')
    expect(policies.find(p => p.id === p2!.id)?.status).toBe('active')

    await activatePolicy(p1!.id, 1500)
    const rolled = await listPolicies()
    expect(rolled.find(p => p.id === p1!.id)?.status).toBe('active')
    expect(rolled.find(p => p.id === p2!.id)?.status).toBe('retired')

    await retirePolicy(p1!.id)
    expect((await listPolicies()).find(p => p.id === p1!.id)?.status).toBe('retired')
  })

  it('关闭经验库后不注入任何经验与策略', async () => {
    const items = await saveCandidateFindings(['规则 A'], 1000)
    await setPlaybookItemStatus(items[0].id, 'active', 1100)
    expect((await getInjectionRules()).items).toHaveLength(1)
    await setPlaybookEnabled(false)
    expect(await isPlaybookEnabled()).toBe(false)
    expect(await getInjectionRules()).toEqual({ items: [], policyRules: [] })
    await setPlaybookEnabled(true)
    expect((await getInjectionRules()).items).toHaveLength(1)
  })

  it('晋级评估在样本不足时给出原因', async () => {
    const items = await saveCandidateFindings(['规则 A'], 1000)
    const policy = await createCandidatePolicyFromItems(items, undefined, 1000)
    const decision = await evaluatePromotion(policy!.id)
    expect(decision?.promote).toBe(false)
    expect(decision?.reasons.join()).toContain('样本不足')
    expect(await evaluatePromotion('not-exist')).toBeNull()
  })

  it('重置清空经验与策略', async () => {
    const items = await saveCandidateFindings(['规则 A'], 1000)
    await createCandidatePolicyFromItems(items, undefined, 1000)
    await resetPlaybook()
    expect(await listPlaybookItems()).toEqual([])
    expect(await listPolicies()).toEqual([])
  })
})
