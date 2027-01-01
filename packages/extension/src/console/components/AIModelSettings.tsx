import { useEffect, useState } from 'react'
import { CheckCircle2, ExternalLink, Eye, EyeOff, Loader2, PlugZap, Sparkles } from 'lucide-react'
import { describeRouting } from '@ugaeo/core'
import {
  DEFAULT_AI_SETTINGS,
  getAISettings,
  maskApiKey,
  saveAISettings,
  type AISettings,
} from '../../lib/ai-settings'
import { OFFICIAL_SITE_URL, openOfficialTokenPage } from '../../lib/official-site'
import { flushVaultSync } from '../../lib/key-vault'
import { KeyVaultPanel } from '../../components/key-vault-panel'

interface Props {
  focus?: 'text' | 'image'
}

/**
 * 官方鱼骨API 配置（v4 M6）
 *
 * 用户只需要填自己的 API Key：请求地址固定、模型按任务自动路由（高级里才开放档位与手动模型）。
 * 界面不显示接口地址，统一叫「官方鱼骨API」。
 */
export function AIModelSettings({ focus }: Props) {
  const [settings, setSettings] = useState<AISettings>({ ...DEFAULT_AI_SETTINGS })
  const [loaded, setLoaded] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null)

  useEffect(() => {
    getAISettings()
      .then(next => {
        setSettings(next)
        setLoaded(true)
      })
      .catch(() => setLoaded(true))
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes.aiSettings) return
      const next = changes.aiSettings.newValue as Partial<AISettings> | undefined
      if (next) setSettings(prev => ({ ...prev, ...next }))
    }
    chrome.storage.onChanged.addListener(onChanged)
    return () => chrome.storage.onChanged.removeListener(onChanged)
  }, [])

  const update = async (patch: Partial<AISettings>) => {
    setSettings(prev => ({ ...prev, ...patch }))
    try {
      const saved = await saveAISettings(patch)
      setSettings(saved)
    } catch (error) {
      setMessage({ kind: 'error', text: `保存失败：${(error as Error).message}` })
    }
  }

  const test = async () => {
    if (testing) return
    if (!settings.apiKey?.trim()) {
      setMessage({ kind: 'error', text: '先填入你的 API Key' })
      return
    }
    setTesting(true)
    setMessage(null)
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'AI_TEST',
        payload: { baseUrl: settings.baseUrl, apiKey: settings.apiKey, model: settings.manualModel?.trim() || settings.model },
      })
      if (response?.ok) {
        setMessage({ kind: 'ok', text: `官方鱼骨API · 已连接${response.data?.model ? `（${response.data.model}）` : ''}` })
      } else {
        setMessage({ kind: 'error', text: response?.error || '连接失败，请检查 Key 是否有效' })
      }
    } catch (error) {
      setMessage({ kind: 'error', text: (error as Error).message })
    } finally {
      setTesting(false)
    }
  }

  const routing = describeRouting(settings.modelTier)
  const ready = settings.enabled && !!settings.apiKey?.trim()

  return (
    <div className="space-y-4 text-xs">
      <a
        href={OFFICIAL_SITE_URL}
        target="_blank"
        rel="noreferrer"
        className="group flex items-start gap-2.5 rounded-lg border border-primary/25 bg-primary/[0.04] p-3 transition-colors hover:border-primary/50 hover:bg-primary/[0.08]"
      >
        <Sparkles className="mt-0.5 h-4 w-4 flex-shrink-0 text-violet-500" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-xs font-medium">
            官方鱼骨API（最适配本插件）
            <ExternalLink className="h-3 w-3 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            先获取自己的 API Key，复制后填到下方「API Key」。接入已固定，模型按任务自动选择。
          </p>
        </div>
      </a>

      <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2.5">
        <div>
          <p className="flex items-center gap-1.5 font-medium">
            <Sparkles className="h-3.5 w-3.5 text-violet-500" /> 官方鱼骨API
            {ready && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {ready ? '已配置 · 模型按任务自动选择' : '填入你的 API Key 即可使用 AI 全部能力'}
          </p>
        </div>
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={e => void update({ enabled: e.target.checked })}
          />
          启用 AI 能力
        </label>
      </div>

      <div className="space-y-1.5">
        <label className="text-[11px] font-medium">API Key</label>
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <input
              className="uga-input w-full pr-8 text-xs"
              type={showKey ? 'text' : 'password'}
              placeholder="粘贴你在鱼骨算力平台创建的 Key"
              value={settings.apiKey}
              onChange={e => void update({ apiKey: e.target.value.trim() })}
              onBlur={() => void flushVaultSync()}
              autoComplete="off"
            />
            <button
              type="button"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => setShowKey(prev => !prev)}
              title={showKey ? '隐藏' : '显示'}
            >
              {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
          <button className="uga-btn-secondary flex-shrink-0 px-2.5 py-1.5" onClick={() => void test()} disabled={testing || !loaded}>
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
            测试连接
          </button>
        </div>
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{settings.apiKey ? `已保存：${maskApiKey(settings.apiKey)}` : 'Key 只保存在本机浏览器，不会上传'}</span>
          <button className="flex items-center gap-1 text-primary hover:underline" onClick={() => openOfficialTokenPage()}>
            去官方平台取 Key <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      </div>

      <KeyVaultPanel apiKey={settings.apiKey} />

      {message && (
        <p
          className={`rounded-md px-2.5 py-1.5 text-[11px] ${
            message.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-700'
              : message.kind === 'error'
                ? 'bg-red-50 text-red-700'
                : 'bg-muted text-muted-foreground'
          }`}
        >
          {message.text}
        </p>
      )}

      <div className="rounded-lg border">
        <button
          className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium"
          onClick={() => setAdvancedOpen(prev => !prev)}
        >
          <span>高级（模型档位与手动指定 — 不推荐修改）</span>
          <span className="text-muted-foreground">{advancedOpen ? '收起' : '展开'}</span>
        </button>
        {advancedOpen && (
          <div className="space-y-3 border-t px-3 py-3">
            <div>
              <p className="mb-1 text-[11px] text-muted-foreground">模型档位</p>
              <div className="flex gap-1.5">
                {([
                  ['economy', '省算力'],
                  ['balanced', '均衡（推荐）'],
                  ['quality', '高质量'],
                ] as const).map(([tier, label]) => (
                  <button
                    key={tier}
                    className={`rounded-md border px-2 py-1 text-[11px] ${
                      settings.modelTier === tier ? 'border-primary/50 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50'
                    }`}
                    onClick={() => void update({ modelTier: tier })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                当前路由：短任务 {routing.light} · 常规 {routing.standard} · 长文/复盘 {routing.deep} · 生图 {routing.image} · 向量 {routing.embedding}
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <p className="mb-1 text-[11px] text-muted-foreground">手动指定文本模型（留空自动）</p>
                <input
                  className="uga-input w-full text-[11px]"
                  placeholder="例如 gpt-4o-mini"
                  value={settings.manualModel || ''}
                  onChange={e => void update({ manualModel: e.target.value.trim() })}
                  autoComplete="off"
                />
              </div>
              <div>
                <p className="mb-1 text-[11px] text-muted-foreground">
                  手动指定生图模型（留空用默认{settings.imageModel ? '' : ` ${routing.image}`}）
                </p>
                <input
                  className="uga-input w-full text-[11px]"
                  placeholder={focus === 'image' ? '例如 gpt-image-1' : '留空自动'}
                  value={settings.imageModel || ''}
                  onChange={e => void update({ imageModel: e.target.value.trim() })}
                  autoComplete="off"
                />
              </div>
            </div>
            <label className="flex cursor-pointer items-start gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={settings.autoRevise === true}
                onChange={e => void update({ autoRevise: e.target.checked })}
                className="mt-0.5"
              />
              <span>
                生成后自动修订（按规则建议最多修订 1 轮，约多花 1 次调用；默认关闭）
              </span>
            </label>
            <p className="text-[10.5px] leading-relaxed text-muted-foreground">
              省钱建议：保持「均衡」即可。标题、摘要、标签等短任务会自动用轻模型，长文与周复盘才用大模型；知识库只注入相关片段。
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
