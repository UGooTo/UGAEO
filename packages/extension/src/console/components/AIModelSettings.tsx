import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, ExternalLink, Eye, EyeOff, Loader2, PlugZap, RefreshCw, Sparkles } from 'lucide-react'
import { AI_FUNCTIONS, EMBEDDING_MODEL, describeRouting, describeTier, type AIFunctionId } from '@ugaeo/core'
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
  const [testOk, setTestOk] = useState(false)
  const [pulling, setPulling] = useState<'text' | 'image' | null>(null)
  // 默认展开：档位与模型选择是常用项，折叠起来容易被忽略
  const [advancedOpen, setAdvancedOpen] = useState(true)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null)
  const autoPulled = useRef(false)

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
    // Key / 档位 / 模型改了，之前那次「测试通过」不再作数，按钮恢复默认样式
    if (
      patch.apiKey !== undefined ||
      patch.manualModel !== undefined ||
      patch.imageModel !== undefined ||
      patch.modelTier !== undefined
    ) {
      setTestOk(false)
    }
    setSettings(prev => ({ ...prev, ...patch }))
    try {
      const saved = await saveAISettings(patch)
      setSettings(saved)
    } catch (error) {
      setMessage({ kind: 'error', text: `保存失败：${(error as Error).message}` })
    }
  }

  // 已拉取到的模型库（文本/推理 与 生图 两组），档位默认模型据此挑在架的最新款
  const catalog = { chat: settings.models, image: settings.imageModels }
  const routing = describeRouting(settings.modelTier, null, catalog)

  /** 分功能模型：留空表示跟随档位（不写入 storage，避免脏键） */
  const taskModels = settings.taskModels || {}
  const setTaskModel = (fnId: AIFunctionId, value: string) => {
    const next = { ...taskModels }
    if (value.trim()) next[fnId] = value.trim()
    else delete next[fnId]
    void update({ taskModels: next })
  }

  /**
   * 拉取模型库（官方鱼骨API /models → 按能力分类成 AI 逻辑/文本 与 生图/成片两组）
   * 结果写回 aiSettings.models / imageModels，后续下拉直接选，不再手输模型名。
   */
  const pullModels = async (kind: 'text' | 'image') => {
    if (pulling) return
    if (!settings.apiKey?.trim()) {
      setMessage({ kind: 'error', text: '先填入 API Key，再拉取模型' })
      return
    }
    setPulling(kind)
    setMessage(null)
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'AI_LIST_MODEL_LIBRARY',
        payload: { apiKey: settings.apiKey },
      })
      if (!response?.ok || !response?.data) {
        setMessage({ kind: 'error', text: response?.error || '拉取模型失败，请检查 API Key 与网络' })
        return
      }
      const data = response.data as { chat?: string[]; image?: string[] }
      const chat = Array.isArray(data.chat) ? data.chat : []
      const image = Array.isArray(data.image) ? data.image : []
      await update({ models: chat, imageModels: image })
      setMessage({ kind: 'ok', text: `已拉取模型：AI逻辑/文本 ${chat.length} 个 · 生图/成片 ${image.length} 个` })
    } catch (error) {
      setMessage({ kind: 'error', text: `拉取模型失败：${(error as Error).message}` })
    } finally {
      setPulling(null)
    }
  }

  // 已有 Key 但还没拉过模型时，打开设置自动拉一次（静默，失败等用户手动点「拉取模型」）
  useEffect(() => {
    if (!loaded || autoPulled.current) return
    if (!settings.apiKey?.trim()) return
    if (settings.models.length > 0 || settings.imageModels.length > 0) return
    autoPulled.current = true
    void pullModels('text')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, settings.apiKey, settings.models.length, settings.imageModels.length])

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
        payload: { baseUrl: settings.baseUrl, apiKey: settings.apiKey, model: settings.manualModel?.trim() || routing.standard },
      })
      if (response?.ok) {
        setTestOk(true)
        // 测试通过即认为 Key 可用：顺手打开 AI 总开关（不改动其它设置）
        if (!settings.enabled) void update({ enabled: true })
        setMessage({ kind: 'ok', text: `官方鱼骨API · 已连接${response.data?.model ? `（${response.data.model}）` : ''}` })
      } else {
        setTestOk(false)
        setMessage({ kind: 'error', text: response?.error || '连接失败，请检查 Key 是否有效' })
      }
    } catch (error) {
      setTestOk(false)
      setMessage({ kind: 'error', text: (error as Error).message })
    } finally {
      setTesting(false)
    }
  }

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

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-medium">API Key</label>
          <button className="flex items-center gap-1 text-[10.5px] text-primary hover:underline" onClick={() => openOfficialTokenPage()}>
            去官方平台取 Key <ExternalLink className="h-3 w-3" />
          </button>
        </div>
        <p className="text-[10.5px] text-muted-foreground">填入你的 API Key 即可使用 AI 全部能力</p>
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
          <button
            className={`uga-btn-secondary flex-shrink-0 px-2.5 py-1.5 transition-colors ${
              testOk
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                : ''
            }`}
            onClick={() => void test()}
            disabled={testing || !loaded}
            title={testOk ? '连接正常，可再次点击重新测试' : '测试当前 Key 与所选模型是否连通'}
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : testOk ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <PlugZap className="h-3.5 w-3.5" />
            )}
            测试连接
          </button>
        </div>
        <p className="text-[10.5px] text-muted-foreground">
          {settings.apiKey
            ? `已保存：${maskApiKey(settings.apiKey)} · 填好 Key 点「完成」即自动开启 AI 能力`
            : 'Key 只保存在本机浏览器，不会上传'}
        </p>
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
          <span>高级（模型档位与模型选择 — 不推荐修改）</span>
          <span className="text-muted-foreground">{advancedOpen ? '收起' : '展开'}</span>
        </button>
        {advancedOpen && (
          <div className="space-y-3 border-t px-3 py-3">
            <div>
              <p className="mb-1 text-[11px] text-muted-foreground">模型档位</p>
              <div className="flex gap-1.5">
                {(['economy', 'balanced', 'quality'] as const).map(tier => {
                  const info = describeTier(tier, catalog)
                  return (
                    <button
                      key={tier}
                      className={`rounded-md border px-2 py-1 text-[11px] ${
                        settings.modelTier === tier ? 'border-primary/50 bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50'
                      }`}
                      title={`AI逻辑/文本：${info.text} · 生图/成片：${info.image}`}
                      onClick={() => void update({ modelTier: tier })}
                    >
                      {info.label}
                    </button>
                  )
                })}
              </div>
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                当前档位默认：AI逻辑/文本 {routing.standard} · 生图/成片 {routing.image} · 向量 {routing.embedding}
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <p className="text-[11px] text-muted-foreground">【AI逻辑/文本】</p>
                  <button
                    type="button"
                    onClick={() => void pullModels('text')}
                    disabled={pulling !== null || !settings.apiKey?.trim()}
                    className="flex items-center gap-1 text-[10.5px] text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {pulling === 'text'
                      ? <Loader2 className="h-3 w-3 animate-spin" />
                      : <RefreshCw className="h-3 w-3" />}
                    拉取模型
                  </button>
                </div>
                <select
                  className="uga-input w-full text-[11px]"
                  value={settings.manualModel || ''}
                  onChange={e => void update({ manualModel: e.target.value })}
                >
                  <option value="">自动（当前档位：{routing.standard}）</option>
                  {settings.manualModel && !settings.models.includes(settings.manualModel) && (
                    <option value={settings.manualModel}>{settings.manualModel}（当前已选）</option>
                  )}
                  {settings.models.map(model => (
                    <option key={model} value={model}>{model}</option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  {settings.models.length > 0
                    ? `来自官方鱼骨API 的文本 / 推理模型（${settings.models.length} 个），留「自动」按档位选`
                    : '点右上角「拉取模型」，从官方鱼骨API 返回的文本 / 推理模型里选'}
                </p>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <p className="text-[11px] text-muted-foreground">【生图/成片】</p>
                  <button
                    type="button"
                    onClick={() => void pullModels('image')}
                    disabled={pulling !== null || !settings.apiKey?.trim()}
                    className="flex items-center gap-1 text-[10.5px] text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {pulling === 'image'
                      ? <Loader2 className="h-3 w-3 animate-spin" />
                      : <RefreshCw className="h-3 w-3" />}
                    拉取模型
                  </button>
                </div>
                <select
                  className="uga-input w-full text-[11px]"
                  value={settings.imageModel || ''}
                  onChange={e => void update({ imageModel: e.target.value })}
                >
                  <option value="">自动（当前档位：{routing.image}）</option>
                  {settings.imageModel && !settings.imageModels.includes(settings.imageModel) && (
                    <option value={settings.imageModel}>{settings.imageModel}（当前已选）</option>
                  )}
                  {settings.imageModels.map(model => (
                    <option key={model} value={model}>{model}</option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  {settings.imageModels.length > 0
                    ? `来自官方鱼骨API 的生图模型（${settings.imageModels.length} 个），留「自动」按档位选`
                    : '点右上角「拉取模型」，从官方鱼骨API 返回的生图模型里选'}
                </p>
              </div>
            </div>
            <div className="space-y-2.5 rounded-lg border p-3">
              <div>
                <p className="text-[11px] font-medium">分功能模型（覆盖 UGAEO 全部 AI 功能）</p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                  每个功能都可单独选模型（与上面【AI逻辑/文本】【生图/成片】同一套模型库）；留「自动」则跟随全局选择与档位。某个功能报错、太慢或想省钱时只换这一项。
                </p>
              </div>
              <div className="space-y-2.5">
                {AI_FUNCTIONS.map(fn => {
                  const isImage = fn.kind === 'image'
                  const isEmbedding = fn.kind === 'embedding'
                  const pullKind: 'text' | 'image' = isImage ? 'image' : 'text'
                  const options = isImage
                    ? settings.imageModels
                    : isEmbedding
                      ? Array.from(new Set([EMBEDDING_MODEL, ...settings.models]))
                      : settings.models
                  const value = taskModels[fn.id] || ''
                  const autoModel = isImage
                    ? settings.imageModel?.trim() || routing.image
                    : isEmbedding
                      ? EMBEDDING_MODEL
                      : settings.manualModel?.trim() || routing.standard
                  return (
                    <div key={fn.id}>
                      <div className="mb-1 flex items-center justify-between gap-1">
                        <p className="truncate text-[11px] text-muted-foreground" title={fn.hint}>{fn.label}</p>
                        <button
                          type="button"
                          onClick={() => void pullModels(pullKind)}
                          disabled={pulling !== null || !settings.apiKey?.trim()}
                          className="flex flex-shrink-0 items-center gap-1 text-[10.5px] text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {pulling === pullKind
                            ? <Loader2 className="h-3 w-3 animate-spin" />
                            : <RefreshCw className="h-3 w-3" />}
                          拉取模型
                        </button>
                      </div>
                      <select
                        className="uga-input w-full text-[11px]"
                        value={value}
                        aria-label={`${fn.label} 模型`}
                        onChange={e => setTaskModel(fn.id, e.target.value)}
                      >
                        <option value="">自动（{autoModel}）</option>
                        {value && !options.includes(value) && (
                          <option value={value}>{value}（当前已选）</option>
                        )}
                        {options.map(model => (
                          <option key={model} value={model}>{model}</option>
                        ))}
                      </select>
                      <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{fn.hint}</p>
                    </div>
                  )
                })}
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
              省钱建议：保持「均衡」即可。省算力 = deepseek-v4.1-flash + 豆包 Seedream 5.5；均衡 = deepseek-v4-pro + 豆包 Seedream 5.5；高质量 = GPT 最新版 + GPT 最新生图。
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
