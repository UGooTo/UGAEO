/**
 * 热榜服务设置（v5.2.1）
 *
 * 开源后同时面向个人、企业、公司，用量不确定：
 * - 不部署也能用：留空 = 本机直连 + 本地缓存；
 * - 自建 / 企业 / 公共实例：填自己的 Worker 地址，可先「测试连接」再保存；
 * - 本机设置优先于版本内置默认值，可随时「恢复默认」。
 * 只影响六平台热点抓取，不涉及账号、内容与 AI 密钥。
 */
import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Globe2, Loader2, RotateCcw, Save, Wifi, XCircle } from 'lucide-react'
import {
  builtinWorkerOrigin,
  probeWorkerOrigin,
  readEffectiveWorkerOrigin,
  readStoredWorkerOrigin,
  saveWorkerOrigin,
  type WorkerProbeResult,
} from '../../lib/hotlist/worker-origin'

export function HotServiceSettings() {
  const [input, setInput] = useState('')
  const [effective, setEffective] = useState('')
  const [stored, setStored] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState<'save' | 'test' | 'reset' | null>(null)
  const [probe, setProbe] = useState<WorkerProbeResult | null>(null)
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    const [current, own] = await Promise.all([readEffectiveWorkerOrigin(), readStoredWorkerOrigin()])
    setEffective(current)
    setStored(own)
    setInput(own || builtinWorkerOrigin())
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const save = async () => {
    if (busy) return
    setBusy('save')
    setError('')
    setProbe(null)
    try {
      const result = await saveWorkerOrigin(input)
      if (!result.ok) {
        setError(result.error)
        return
      }
      await reload()
      setInput(result.origin)
    } finally {
      setBusy(null)
    }
  }

  const reset = async () => {
    if (busy) return
    setBusy('reset')
    setError('')
    setProbe(null)
    try {
      await saveWorkerOrigin('')
      await reload()
    } finally {
      setBusy(null)
    }
  }

  const test = async () => {
    if (busy) return
    setBusy('test')
    setError('')
    setProbe(null)
    try {
      setProbe(await probeWorkerOrigin(input))
    } finally {
      setBusy(null)
    }
  }

  const builtin = builtinWorkerOrigin()

  return (
    <div className="mt-4 space-y-2 border-t pt-4">
      <h3 className="flex items-center gap-1.5 text-xs font-medium">
        <Globe2 className="h-3.5 w-3.5 text-primary" /> 热榜服务（可选）
      </h3>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        六平台热点的抓取地址。可以填自己部署的 Worker、公司内部实例或社区公共实例；留空 = 直接在本机抓取（微博 / 抖音 / 知乎较稳，其余平台可能时好时坏）。只影响热榜，不涉及账号、内容与 AI 密钥。
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          className="uga-input h-8 min-w-[220px] flex-1 text-[11px]"
          placeholder="https://your-worker.workers.dev（留空 = 本机直连）"
          value={input}
          onChange={event => setInput(event.target.value)}
          spellCheck={false}
        />
        <button
          className="uga-btn-secondary h-8 px-2.5 text-[11px]"
          onClick={() => void test()}
          disabled={busy !== null}
        >
          {busy === 'test' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wifi className="h-3 w-3" />}
          测试连接
        </button>
        <button
          className="uga-btn-primary h-8 px-2.5 text-[11px]"
          onClick={() => void save()}
          disabled={busy !== null}
        >
          {busy === 'save' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
          保存
        </button>
        <button
          className="uga-btn-ghost h-8 px-2 text-[11px]"
          onClick={() => void reset()}
          disabled={busy !== null || stored === undefined}
          title="清除本机设置，恢复版本默认"
        >
          {busy === 'reset' ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
          恢复默认
        </button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        当前生效：
        {effective ? (
          <code className="rounded bg-muted px-1 text-[10.5px]">{effective}</code>
        ) : (
          '本机直连 + 本地缓存'
        )}
        {stored !== undefined ? '（本机设置）' : builtin ? '（版本内置默认值）' : ''}
      </p>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
      {probe && (
        <p className={`flex items-start gap-1.5 text-[11px] ${probe.ok ? 'text-emerald-700' : 'text-red-600'}`}>
          {probe.ok ? (
            <CheckCircle2 className="mt-0.5 h-3 w-3 flex-shrink-0" />
          ) : (
            <XCircle className="mt-0.5 h-3 w-3 flex-shrink-0" />
          )}
          <span>
            {probe.ok
              ? `连接成功：热榜服务正常，${probe.platforms || 0} 个平台${probe.edgeCache ? '，边缘缓存已开' : ''}${probe.kv ? '，KV 已绑' : '，未绑 KV'}`
              : `连接失败：${probe.error}`}
          </span>
        </p>
      )}
    </div>
  )
}
