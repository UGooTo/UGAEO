import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { maskKey } from '../src/lib/credential-vault'
import { OIDC_AUTHORITY, OIDC_CLIENT_ID, getRedirectUri } from '../src/lib/oidc'

const read = (path: string) => readFileSync(path, 'utf8')

describe('AI Key 打码', () => {
  it('长 Key 只露头尾', () => {
    expect(maskKey('sk-1234567890abcdefghij')).toBe('sk-123…ghij')
  })

  it('短 Key 只露前两位', () => {
    expect(maskKey('abc123')).toBe('ab****')
  })

  it('空值不报错', () => {
    expect(maskKey('')).toBe('')
    expect(maskKey('   ')).toBe('')
  })
})

describe('OIDC 配置', () => {
  it('authority 与 client_id 指向 Casdoor', () => {
    expect(OIDC_AUTHORITY).toBe('https://auth.ugooto.cn')
    expect(OIDC_CLIENT_ID).toBe('973ad1e999833685f59a')
  })

  it('redirect_uri 用扩展的 chromiumapp.org 回调（而不是官网地址）', () => {
    const uri = getRedirectUri()
    // 测试环境没有 chrome.identity，允许为空；真机必须是 chromiumapp.org
    if (uri) expect(uri).toMatch(/^https:\/\/[a-p]{32}\.chromiumapp\.org\/$/)
  })

  it('扩展 ID 由 manifest.key 固定，否则 redirect_uri 会随路径变化', () => {
    const manifest = JSON.parse(read('manifest.json')) as { key?: string; permissions?: string[] }
    expect(manifest.key, 'manifest 缺少 key：解压安装时扩展 ID 会变，登录回调必然失效').toBeTruthy()
    expect(manifest.permissions, '缺少 identity 权限，launchWebAuthFlow 无法使用').toContain('identity')
  })
})

describe('密钥不出现在客户端代码里', () => {
  it('Client Secret 没有被写进插件源码', () => {
    // 扩展是公开客户端：secret 一旦进包等于公开，只允许服务端持有
    const files = ['src/lib/oidc.ts', 'src/lib/credential-vault.ts', 'src/console/components/UserMenu.tsx']
    for (const file of files) {
      const content = read(file)
      expect(content.includes('e44038a92e467b879bdca0318bf2fe1b4098272c'), `${file} 里出现了 Client Secret`).toBe(false)
      // 注释里提到这个词是允许的（要解释为什么不用），但配置项绝不能出现
      expect(/client_secret\s*:/.test(content), `${file} 里给 client_secret 赋了值`).toBe(false)
    }
  })
})


describe('公式与代码块的提取顺序', () => {
  const processor = read('src/lib/content-processor.ts')

  it('公式还原必须发生在删除 script 之前（否则 MathJax 2 公式会被删光）', () => {
    const callMath = processor.indexOf('normalizeMathFormulas(container)')
    const removeScript = processor.indexOf("removeElements(container, ['iframe', 'script', 'style', 'noscript'])")
    expect(callMath).toBeGreaterThan(0)
    expect(removeScript).toBeGreaterThan(0)
    expect(callMath, 'normalizeMathFormulas 必须在 removeElements(script) 之前调用').toBeLessThan(removeScript)
  })

  it('KaTeX 从 annotation 还原 TeX，而不是保留渲染后的 span 乱码', () => {
    expect(processor).toContain('annotation[encoding="application/x-tex"]')
    expect(processor).toContain('katex-display')
  })
})
