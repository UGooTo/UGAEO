/**
 * v4 M0 基线收口守卫
 *
 * 这一阶段只做「旧入口退出主界面 + 官方 API 固定封装」，用源码断言锁住三件事：
 * 1. 主界面不再露出 Casdoor 登录/个人中心、AI 对话与旧九项菜单；
 * 2. 官方接口地址不再作为文案展示，统一叫「官方鱼骨API」；
 * 3. 旧地址全部重定向到新五入口，不出现白屏。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { ENABLE_KNOWLEDGE, ENABLE_AEO } from '../src/lib/feature-flags'

const read = (p: string) => readFileSync(p, 'utf8')

describe('特征开关默认值', () => {
  it('知识库与采信分默认打开（账号服务已整体下线，不再保留登录开关）', () => {
    expect(ENABLE_KNOWLEDGE).toBe(true)
    expect(ENABLE_AEO).toBe(true)
  })

  it('扩展端不再保留账号面板、账号服务地址与遥测调用', () => {
    const settings = read('src/console/pages/Settings.tsx')
    const endpoints = read('../core/src/endpoints.ts')
    expect(settings).not.toContain('AccountPanel')
    expect(settings).not.toContain("id: 'account'")
    expect(endpoints).not.toContain('ACCOUNT_ORIGIN')
    expect(endpoints).not.toContain('auth.ugooto.cn')
  })
})

describe('M0 主界面收口', () => {
  const app = read('src/console/ConsoleApp.tsx')
  const layout = read('src/console/components/Layout.tsx')
  const publish = read('src/console/pages/Publish.tsx')
  const aiSettings = read('src/console/components/AIModelSettings.tsx')

  it('ConsoleApp 不再挂载 AI 对话、个人中心与旧页面', () => {
    expect(app).not.toContain('AiChatPage')
    expect(app).not.toContain('ProfilePage')
    expect(app).not.toContain('UserMenu')
    expect(app).not.toContain('AccountsPage')
    expect(app).not.toContain('DiagnosticsPage')
  })

  it('旧地址全部重定向到新五入口', () => {
    for (const old of ['/ai-chat', '/me', '/accounts', '/diagnostics', '/history', '/failures', '/sync', '/compose', '/insights']) {
      expect(app).toContain(`path="${old}"`)
    }
    expect(app).toContain('<Navigate to="/"')
    expect(app).toContain('<Navigate to="/settings"')
  })

  it('Layout 不再渲染头像登录菜单', () => {
    expect(layout).not.toContain('<UserMenu')
    expect(layout).not.toContain("import { UserMenu }")
  })

  it('发布页已移除「让 AI 定选题」入口', () => {
    expect(publish).not.toContain('/ai-chat')
    expect(publish).not.toContain('定选题')
  })

  it('AI 设置不再展示域名，统一显示官方鱼骨API', () => {
    expect(aiSettings).not.toContain('api.ugooto-ai.com')
    expect(aiSettings).toContain('官方鱼骨API')
  })
})
