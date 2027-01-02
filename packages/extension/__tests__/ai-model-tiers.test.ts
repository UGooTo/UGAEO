/**
 * 模型档位与模型选择（设置页）守卫
 *
 * 产品口径（2027-01-02）：
 * - 三档默认：省算力 deepseek-v4.1-flash + 豆包 Seedream 5.5；
 *   均衡（默认）deepseek-v4-pro + 豆包 Seedream 5.5；高质量 GPT 最新版 + GPT 最新生图；
 * - 高级里不再让用户手输模型名：两个下拉分别是【AI逻辑/文本】【生图/成片】，
 *   右上角「拉取模型」从官方鱼骨API 的分类结果里选。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { describeRouting, describeTier, pickTierModel, TIER_MODEL_DEFAULTS } from '@ugaeo/core'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

describe('三档默认模型', () => {
  it('均衡（默认）= deepseek-v4-pro + 豆包 Seedream 5.5', () => {
    expect(TIER_MODEL_DEFAULTS.balanced.text).toBe('deepseek-v4-pro')
    expect(TIER_MODEL_DEFAULTS.balanced.image).toBe('doubao-seedream-5-5-261028')
    const routing = describeRouting('balanced')
    expect(routing.standard).toBe('deepseek-v4-pro')
    expect(routing.image).toBe('doubao-seedream-5-5-261028')
    expect(describeTier('balanced').label).toBe('均衡（推荐）')
  })

  it('省算力 = deepseek-v4.1-flash + 豆包 Seedream 5.5', () => {
    expect(TIER_MODEL_DEFAULTS.economy.text).toBe('deepseek-v4.1-flash')
    expect(TIER_MODEL_DEFAULTS.economy.image).toBe('doubao-seedream-5-5-261028')
    expect(describeTier('economy').label).toBe('省算力')
  })

  it('高质量 = GPT 最新旗舰 + GPT 最新生图（有模型库时挑在架最新款）', () => {
    expect(TIER_MODEL_DEFAULTS.quality.text).toBe('gpt-6.3-astra')
    expect(TIER_MODEL_DEFAULTS.quality.image).toBe('gpt-image-2.6-sunburst')
    expect(describeTier('quality').label).toBe('高质量')
    // 鱼骨 API 在架列表里出现更新的 GPT 时自动跟上
    const catalog = {
      chat: ['gpt-6.3-astra', 'gpt-6.4-sol', 'gpt-6.4-mini', 'deepseek-v4-pro'],
      image: ['gpt-image-2.6-sunburst', 'gpt-image-2.7-flare', 'doubao-seedream-5-5-261028'],
    }
    expect(pickTierModel('quality', 'text', catalog)).toBe('gpt-6.4-sol')
    expect(pickTierModel('quality', 'image', catalog)).toBe('gpt-image-2.7-flare')
    expect(pickTierModel('balanced', 'image', catalog)).toBe('doubao-seedream-5-5-261028')
  })
})

describe('设置页高级区：下拉选模型 + 拉取模型', () => {
  const settings = read('../src/console/components/AIModelSettings.tsx')
  const drawer = read('../src/popup/components/SettingsDrawer.tsx')

  it('两个字段改名为【AI逻辑/文本】与【生图/成片】，并各有「拉取模型」按钮', () => {
    expect(settings).toContain('【AI逻辑/文本】')
    expect(settings).toContain('【生图/成片】')
    expect(settings).toContain('拉取模型')
    expect(settings).toContain('AI_LIST_MODEL_LIBRARY')
    expect(settings).toContain('manualModel')
    expect(settings).toContain('imageModel')
  })

  it('不再有手动输入模型名的文本框与旧标题', () => {
    expect(settings).not.toContain('手动指定文本模型')
    expect(settings).not.toContain('手动指定生图模型')
    expect(settings).not.toContain('例如 gpt-4o-mini')
    expect(settings).not.toContain('例如 gpt-image-1')
  })

  it('两组模型各自来自拉取结果的分类（chat / image）', () => {
    expect(settings).toContain('settings.models.map')
    expect(settings).toContain('settings.imageModels.map')
    expect(settings).toContain('data.chat')
    expect(settings).toContain('data.image')
  })

  it('弹窗设置同样改成 AI逻辑/文本 与 生图/成片 下拉，且留「自动」按档位', () => {
    expect(drawer).toContain('AI逻辑/文本')
    expect(drawer).toContain('生图/成片')
    expect(drawer).not.toContain('未选择（AI 配图不可用）')
    expect(drawer).toContain('拉取模型')
  })
})

describe('AI 模型弹窗收敛（2027-01-02 改版）', () => {
  const settings = read('../src/console/components/AIModelSettings.tsx')
  const dialog = read('../src/console/components/AISettingsDialog.tsx')
  const layout = read('../src/console/components/Layout.tsx')
  const quick = read('../src/console/components/QuickStartGuide.tsx')

  it('去掉单独的「启用 AI 能力」勾选卡，API Key 提上来并带说明', () => {
    expect(settings).not.toContain('启用 AI 能力')
    expect(settings).not.toContain('update({ enabled: e.target.checked })')
    expect(settings).toContain('填入你的 API Key 即可使用 AI 全部能力')
    // API Key 区块排在高级折叠之前、并且紧跟顶部说明卡
    expect(settings.indexOf('API Key</label>')).toBeLessThan(settings.indexOf('高级（模型档位与模型选择'))
    expect(settings.indexOf('官方鱼骨API（最适配本插件）')).toBeLessThan(settings.indexOf('API Key</label>'))
  })

  it('点「完成」自动启用 AI 能力与开关', () => {
    expect(dialog).toContain("saveAISettings({ enabled: true })")
    expect(dialog).toContain('自动启用 AI')
  })

  it('测试连接成功后按钮变绿（testOk 状态）', () => {
    expect(settings).toContain('testOk')
    expect(settings).toContain('emerald')
    expect(settings).toContain('setTestOk(true)')
    expect(settings).toContain('setTestOk(false)')
  })

  it('高级区默认展开', () => {
    expect(settings).toContain('useState(true)')
    expect(settings).not.toContain('useState(Boolean(focus))')
  })

  it('侧边栏 AI 卡片按档位/手动模型同步显示文本与生图模型', () => {
    expect(layout).toContain('describeRouting(')
    expect(layout).toContain('settings?.manualModel?.trim()')
    expect(layout).toContain('settings?.imageModel?.trim()')
    expect(layout).toContain('文本 · {textModel}')
    expect(layout).toContain('生图 · {imageModel')
  })

  it('《一分钟上手操作指南》更新到最新版（7 步，覆盖最新功能）', () => {
    for (const keyword of ['密钥保险箱', '拉取模型', '找选题', '热点雷达', '选题库', 'ImageTextStudio', '图文兜底发布', '不要点「移除」']) {
      expect(quick, keyword).toContain(keyword)
    }
  })

  it('侧边栏上手指南是单行长条按钮，不带副标题', () => {
    expect(quick).toContain('whitespace-nowrap')
    expect(quick).toContain('一分钟上手操作指南')
    expect(quick).not.toContain('7 步跑通')
  })
})

describe('去配置 AI 直达 AI 设置 + 分功能模型 + 找选题前置提示', () => {
  const dashboard = read('../src/console/pages/Dashboard.tsx')
  const settingsPage = read('../src/console/pages/Settings.tsx')
  const findTopics = read('../src/console/components/topics/FindTopics.tsx')
  const topicList = read('../src/console/components/topics/TopicList.tsx')
  const settingsForm = read('../src/console/components/AIModelSettings.tsx')

  it('总控台头部「去配置 AI」与快捷入口「配模型」直达 设置 → AI 设置', () => {
    expect(dashboard).toContain("navigate('/settings?tab=ai')")
    expect(dashboard).toContain("to: '/settings?tab=ai'")
    expect(dashboard).toContain('去配置 AI')
  })

  it('设置页用 ?tab=ai 定位到 AI 设置', () => {
    expect(settingsPage).toContain('useSearchParams')
    expect(settingsPage).toContain("searchParams.get('tab')")
    expect(settingsPage).toContain('TAB_IDS')
  })

  it('找选题无依据时先提示用户输入内容，不发 AI 请求', () => {
    expect(findTopics).toContain('AI 推荐选题需要先有一点依据')
    expect(findTopics).toContain('topicSeed')
    expect(findTopics).toContain('分功能模型')
    expect(topicList).toContain('onRecommend(draft.trim())')
  })

  it('AI 设置提供分功能模型下拉，覆盖全部 AI 功能', () => {
    expect(settingsForm).toContain('AI_FUNCTIONS.map')
    expect(settingsForm).toContain('分功能模型')
    expect(settingsForm).toContain('taskModels')
  })
})
