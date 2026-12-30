/**
 * 匿名安装标识（installId）
 *
 * 不登录也能统计「有多少人在用」：首次启动生成 uuid 持久化在 chrome.storage.local，
 * 之后所有遥测事件携带它；不含任何设备指纹或个人信息。
 */
const INSTALL_KEY = 'installId'

function uuid(): string {
  const anyCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (anyCrypto?.randomUUID) return anyCrypto.randomUUID()
  return `inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

export async function getInstallId(): Promise<string> {
  const stored = await chrome.storage.local.get(INSTALL_KEY)
  const existing = stored[INSTALL_KEY]
  if (typeof existing === 'string' && existing) return existing
  const fresh = uuid()
  await chrome.storage.local.set({ [INSTALL_KEY]: fresh })
  return fresh
}
