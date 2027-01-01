/**
 * AI 设置的兼容与提示文案
 *
 * 三件事必须有保障：
 * 1. 老版本存的数据里没有 imageModel，读出来不能是 undefined（界面会显示 "undefined"）；
 * 2. 编辑器面板要能说清「到底缺什么」——没填 Key 和开关没开是两件事；
 * 3. 生图可用性只看生图模型，不能拿文本模型顶。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_AI_SETTINGS,
  describeAIBlocker,
  getAISettings,
  isImageReady,
  saveAISettings,
  toAIConfig,
  type AISettings,
} from '../src/lib/ai-settings'
import { DEFAULT_AI_BASE_URL } from '@ugaeo/core'

const READY: AISettings = {
  ...DEFAULT_AI_SETTINGS,
  enabled: true,
  apiKey: 'sk-test',
  model: 'deepseek-v4.1-flash',
  imageModel: 'doubao-seedream-4-0-250828',
}

beforeEach(() => {
  // vitest.setup.ts 里 beforeEach 会清空 mock storage
})

describe('旧版本数据兼容', () => {
  it('没有 imageModel / imageModels 字段时给空值，而不是 undefined', async () => {
    await chrome.storage.local.set({
      aiSettings: { enabled: true, apiKey: 'sk-x', model: 'gpt-4o', models: ['gpt-4o'] },
    })

    const settings = await getAISettings()
    expect(settings.imageModel).toBe('')
    expect(settings.imageModels).toEqual([])
    expect(settings.model).toBe('gpt-4o')
  })

  it('保存生图模型后能读回来', async () => {
    await saveAISettings({ imageModel: 'flux-1.1-pro', imageModels: ['flux-1.1-pro'] })
    const settings = await getAISettings()
    expect(settings.imageModel).toBe('flux-1.1-pro')
    expect(settings.imageModels).toEqual(['flux-1.1-pro'])
  })
})

describe('官方鱼骨 API 固定接入', () => {
  it('历史数据里的其它地址读出来会被拉回官方地址', async () => {
    await chrome.storage.local.set({
      aiSettings: { enabled: true, apiKey: 'sk-x', baseUrl: 'https://evil.example/v1' },
    })
    const settings = await getAISettings()
    expect(settings.baseUrl).toBe(DEFAULT_AI_BASE_URL)
    expect(toAIConfig(settings).baseUrl).toBe(DEFAULT_AI_BASE_URL)
  })

  it('保存时也无法把地址改走', async () => {
    await saveAISettings({ baseUrl: 'https://other.example/v1' })
    const settings = await getAISettings()
    expect(settings.baseUrl).toBe(DEFAULT_AI_BASE_URL)
  })
})

describe('isImageReady', () => {
  it('只配了文本模型不算生图可用', () => {
    expect(isImageReady({ ...READY, imageModel: '' })).toBe(false)
    expect(isImageReady({ ...READY, imageModel: 'seedream' })).toBe(true)
  })

  it('没开开关或没 Key 都不算可用', () => {
    expect(isImageReady({ ...READY, enabled: false })).toBe(false)
    expect(isImageReady({ ...READY, apiKey: '' })).toBe(false)
  })
})

describe('填写 API Key 自动启用 AI（不再单独勾启用开关）', () => {
  it('首次填 Key 即把 enabled 置为 true', async () => {
    expect((await getAISettings()).enabled).toBe(false)
    const saved = await saveAISettings({ apiKey: 'sk-new-key' })
    expect(saved.apiKey).toBe('sk-new-key')
    expect(saved.enabled).toBe(true)
    expect((await getAISettings()).enabled).toBe(true)
  })

  it('明确传 enabled:false 时不会被强制打开（仍可手动关闭）', async () => {
    await saveAISettings({ apiKey: 'sk-new-key' })
    const saved = await saveAISettings({ apiKey: 'sk-new-key', enabled: false })
    expect(saved.enabled).toBe(false)
  })

  it('只改档位 / 模型不会改变已关闭的状态', async () => {
    await saveAISettings({ apiKey: 'sk-new-key', enabled: false })
    await saveAISettings({ modelTier: 'quality' })
    expect((await getAISettings()).enabled).toBe(false)
  })

  it('空 Key 或只清空 Key 不触发自动启用', async () => {
    const cleared = await saveAISettings({ apiKey: '' })
    expect(cleared.enabled).toBe(false)
  })
})

describe('describeAIBlocker', () => {
  it('缺 Key 时优先提示去加 API', () => {
    const blocker = describeAIBlocker({ ...READY, apiKey: '  ' }, 'text')
    expect(blocker?.fix).toBe('apiKey')
    expect(blocker?.message).toContain('API Key')
  })

  it('Key 有了但开关没开，要说开关没开', () => {
    const blocker = describeAIBlocker({ ...READY, enabled: false }, 'text')
    expect(blocker?.fix).toBe('enable')
    expect(blocker?.message).toContain('开关')
  })

  it('文案模式缺文本模型 / 配图模式缺生图模型分别提示', () => {
    expect(describeAIBlocker({ ...READY, model: '' }, 'text')?.message).toContain('文本模型')
    expect(describeAIBlocker({ ...READY, imageModel: '' }, 'image')?.message).toContain('生图模型')
  })

  it('配置齐全时没有阻塞项', () => {
    expect(describeAIBlocker(READY, 'text')).toBeNull()
    expect(describeAIBlocker(READY, 'image')).toBeNull()
  })
})
