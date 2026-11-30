import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { OFFICIAL_SITE_URL, OFFICIAL_TOKEN_URL, openOfficialSite } from '../src/lib/official-site'

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8')

describe('官方站点入口', () => {
  it('地址常量分别是站点首页与取 Key 页', () => {
    expect(OFFICIAL_SITE_URL).toBe('https://api.ugooto-ai.com')
    expect(OFFICIAL_TOKEN_URL).toBe('https://api.ugooto-ai.com/console/token')
  })

  it('无 chrome API 的环境里调用不抛错', () => {
    expect(() => openOfficialSite()).not.toThrow()
  })

  it('开启 AI 时三处开关都会打开取 Key 页面', () => {
    for (const file of [
      'src/console/components/AIModelSettings.tsx',
      'src/console/components/Layout.tsx',
      'src/popup/components/SettingsDrawer.tsx',
    ]) {
      expect(src(file)).toContain('openOfficialTokenPage')
    }
  })

  it('官方站点卡片不再展示裸网址，整卡跳站点首页', () => {
    const settings = src('src/console/components/AIModelSettings.tsx')
    expect(settings).not.toContain('api.ugooto-ai.com/console/token')
    expect(settings).toContain('href={OFFICIAL_SITE_URL}')
  })
})
