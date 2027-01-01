/**
 * 密钥保险箱恢复引导条
 *
 * 只在「本机没有 API Key，但保险箱里有密文」时出现 —— 也就是重装 / 换电脑后。
 * 用户点「恢复」打开 AI 设置，输入口令即可拿回 Key，不用再去平台复制。
 */
import { useCallback, useEffect, useState } from 'react'
import { KeyRound, ShieldCheck } from 'lucide-react'
import { getAISettings } from '../../lib/ai-settings'
import { VAULT_STORAGE_KEY, getVaultStatus } from '../../lib/key-vault'
import { AISettingsDialog } from './AISettingsDialog'

export function KeyVaultRecoveryBanner() {
  const [visible, setVisible] = useState(false)
  const [preview, setPreview] = useState('')
  const [open, setOpen] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const [settings, status] = await Promise.all([getAISettings(), getVaultStatus()])
      setVisible(status.exists && !settings.apiKey.trim())
      setPreview(status.preview)
    } catch {
      setVisible(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if ((area === 'local' && changes.aiSettings) || (area === 'sync' && changes[VAULT_STORAGE_KEY])) {
        void refresh()
      }
    }
    chrome.storage.onChanged.addListener(onChanged)
    return () => chrome.storage.onChanged.removeListener(onChanged)
  }, [refresh])

  if (!visible) return null

  return (
    <>
      <div className="uga-banner uga-banner-info mx-8 mb-3 items-center">
        <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">检测到上次保存的密钥保险箱{preview ? `（${preview}）` : ''}</p>
          <p className="mt-0.5 text-[11px] opacity-80">
            重装或升级不会丢 Key：输入一次保险箱口令即可恢复，不用再去鱼骨平台复制 API Key。
          </p>
        </div>
        <button type="button" className="uga-btn-primary flex-shrink-0 px-3 py-1.5 text-xs" onClick={() => setOpen(true)}>
          <KeyRound className="h-3.5 w-3.5" />
          立即恢复
        </button>
      </div>
      <AISettingsDialog open={open} onClose={() => setOpen(false)} />
    </>
  )
}
