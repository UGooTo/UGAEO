import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpCircle, CheckCircle2, Download, FolderOpen, Loader2, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { isNewerVersion } from '@ugaeo/core'
import type { UpdateInfo } from '../../background/update-service'
import {
  applyInPlaceUpdate,
  canPickDirectory,
  clearUpdateDirectory,
  ensureWritePermission,
  loadUpdateDirectory,
  pickExtensionDirectory,
  saveUpdateDirectory,
  validateExtensionDirectory,
  type DirHandleLike,
  type ExtensionDirInfo,
  type UpdateProgress,
} from '../../lib/updater'

/**
 * 设置 → 版本更新
 *
 * 两条更新路径：
 * 1. 一键原地更新（解压 / 加载已解压的扩展程序安装）：授权一次扩展目录，
 *    之后从 GitHub Release 下载 zip → 校验 → 覆盖同目录 → 自动 reload；
 *    扩展 ID 由 manifest.key 固定，目录不变，所有本地数据（内容、知识库、Key 保险箱、操作暂存）都保留。
 * 2. 手动更新（crx 拖拽 / 商店安装）：保留原来的下载与安装说明。
 */
export function UpdatePanel() {
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [checking, setChecking] = useState(false)
  const [autoCheck, setAutoCheck] = useState(true)
  const [autoUpdate, setAutoUpdate] = useState(false)
  const [dir, setDir] = useState<DirHandleLike | null>(null)
  const [dirInfo, setDirInfo] = useState<ExtensionDirInfo | null>(null)
  const [dirPerm, setDirPerm] = useState<PermissionState | 'unknown'>('unknown')
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [progress, setProgress] = useState<UpdateProgress | null>(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const autoTriedRef = useRef(false)
  const busyRef = useRef(false)
  busyRef.current = busy

  const loadDir = useCallback(async () => {
    const handle = await loadUpdateDirectory()
    if (!handle) return
    try {
      const details = await validateExtensionDirectory(handle)
      setDir(handle)
      setDirInfo(details)
      const perm = handle.queryPermission ? await handle.queryPermission({ mode: 'readwrite' }) : 'granted'
      setDirPerm(perm)
    } catch {
      // 目录被移动 / 换了内容：旧授权作废，重新选择即可
      await clearUpdateDirectory()
      setDir(null)
      setDirInfo(null)
      setDirPerm('unknown')
    }
  }, [])

  const check = useCallback(async (force = true) => {
    setChecking(true)
    setError('')
    try {
      const response = await chrome.runtime.sendMessage({ type: 'UPDATE_CHECK', payload: { force } })
      if (response?.ok) {
        const data = response.data as UpdateInfo | null
        setInfo(data)
        if (data?.error) setError(data.error)
      } else {
        setError(response?.error || '检查更新失败')
      }
    } catch (err) {
      setError((err as Error).message || '检查更新失败')
    } finally {
      setChecking(false)
    }
  }, [])

  // 首次进入：读设置 + 已授权目录 + 检查一次更新
  useEffect(() => {
    let alive = true
    chrome.runtime
      .sendMessage({ type: 'UPDATE_SETTINGS_GET' })
      .then(res => {
        if (!alive || !res?.ok) return
        setAutoCheck(res.data?.autoCheck !== false)
        setAutoUpdate(res.data?.autoUpdate === true)
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) void loadDir()
      })
    void check(true)
    return () => {
      alive = false
    }
  }, [check, loadDir])

  const saveSetting = async (patch: { autoCheck?: boolean; autoUpdate?: boolean }) => {
    await chrome.runtime.sendMessage({ type: 'UPDATE_SETTINGS_SET', payload: patch }).catch(() => undefined)
  }

  const toggleAutoCheck = async () => {
    const next = !autoCheck
    setAutoCheck(next)
    await saveSetting({ autoCheck: next })
  }

  const toggleAutoUpdate = async () => {
    const next = !autoUpdate
    setAutoUpdate(next)
    await saveSetting({ autoUpdate: next })
  }

  const pickDir = async () => {
    if (picking) return
    setPicking(true)
    setError('')
    try {
      const handle = await pickExtensionDirectory()
      const details = await validateExtensionDirectory(handle)
      const granted = await ensureWritePermission(handle, true)
      if (!granted) throw new Error('没有授予该目录的写入权限，无法自动更新')
      await saveUpdateDirectory(handle)
      setDir(handle)
      setDirInfo(details)
      setDirPerm('granted')
    } catch (err) {
      const name = (err as DOMException)?.name
      if (name !== 'AbortError') {
        setError((err as Error).message || '选择目录失败')
      }
    } finally {
      setPicking(false)
    }
  }

  const reauth = async () => {
    if (!dir) return
    setError('')
    try {
      const granted = await ensureWritePermission(dir, true)
      setDirPerm(granted ? 'granted' : 'prompt')
      if (!granted) setError('写入权限未授予，请再试一次')
    } catch (err) {
      setError((err as Error).message || '授权失败')
    }
  }

  const forgetDir = async () => {
    await clearUpdateDirectory()
    setDir(null)
    setDirInfo(null)
    setDirPerm('unknown')
    setProgress(null)
  }

  const runUpdate = useCallback(
    async (interactive = true) => {
      if (busyRef.current) return
      const zip = info?.assets.find(asset => asset.name.toLowerCase().endsWith('.zip'))
      if (!info?.hasUpdate) {
        setError('当前已是最新版本')
        return
      }
      if (!dir) {
        setError('还没有授权扩展安装目录，请先点「选择扩展安装目录」')
        return
      }
      if (!zip) {
        setError('这个 Release 没有上传 zip 安装包，请用手动更新')
        return
      }
      setBusy(true)
      busyRef.current = true
      setError('')
      setDone('')
      try {
        const permitted = await ensureWritePermission(dir, interactive)
        if (!permitted) {
          setError('还没有该目录的写入权限，请点「重新授权」后再更新')
          return
        }
        await validateExtensionDirectory(dir)
        const result = await applyInPlaceUpdate({
          sources: [
            // 优先 GitHub API 资产地址（api.github.com + Accept: octet-stream 跳转下载）：
            // 部分网络直连 github.com/releases/download 会 Failed to fetch，这一步能绕开
            ...(zip.apiUrl ? [{ url: zip.apiUrl, headers: { Accept: 'application/octet-stream' } }] : []),
            { url: zip.url },
          ],
          expectedVersion: info.latest,
          dir,
          onProgress: setProgress,
        })
        setProgress({ phase: 'done', message: `已更新到 v${result.version}，正在重新加载扩展…` })
        setDone(`更新完成：写入 ${result.files} 个文件，正在重新加载 v${result.version}（本机数据全部保留）`)
        setTimeout(() => {
          try {
            chrome.runtime.reload()
          } catch {
            window.location.reload()
          }
        }, 900)
      } catch (err) {
        setError(`更新失败：${(err as Error).message || '未知错误'}`)
        setProgress(null)
      } finally {
        setBusy(false)
        busyRef.current = false
      }
    },
    [dir, info]
  )

  // 自动更新：已授权目录且权限仍有效时，打开本页就自动升级（不会打断正在编辑的页面）
  useEffect(() => {
    if (!info?.hasUpdate || !autoUpdate || !dir || !dirInfo || done) return
    if (autoTriedRef.current || busy) return
    autoTriedRef.current = true
    void (async () => {
      try {
        const permitted = await ensureWritePermission(dir, false)
        if (permitted) await runUpdate(false)
      } catch {
        // 自动更新失败时保留手动按钮
      }
    })()
  }, [autoUpdate, busy, dir, dirInfo, done, info, runUpdate])

  const current = info?.current || ''
  const latest = info?.latest || ''
  const hasUpdate = info?.hasUpdate === true
  // 本机版本比 GitHub 最新 Release 还新：通常是这个版本还没发布 Release，提示出来而不是误报「已是最新」
  const localAhead = Boolean(info && !info.error && !hasUpdate && current && latest && isNewerVersion(current, latest))
  const zip = info?.assets.find(asset => asset.name.toLowerCase().endsWith('.zip'))
  const crx = info?.assets.find(asset => asset.name.toLowerCase().endsWith('.crx'))

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-4 text-xs">
      <section className="uga-card space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-base font-semibold">
              <ArrowUpCircle className="h-4 w-4 text-primary" /> 版本更新
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              当前版本 <span className="font-medium text-foreground">v{current || '—'}</span>
              {info && !info.error && (
                <> · 最新版本 <span className="font-medium text-foreground">v{latest}</span></>
              )}
              {info && !info.error && !hasUpdate && (
                localAhead ? (
                  <span className="ml-2 inline-flex items-center gap-1 text-amber-600">
                    本机版本高于 GitHub 最新 Release，可能该版本尚未发布 Release
                  </span>
                ) : (
                  <span className="ml-2 inline-flex items-center gap-1 text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" /> 已是最新
                  </span>
                )
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button className="uga-btn-secondary px-3 py-1.5 text-[11px]" onClick={() => void check(true)} disabled={checking}>
              {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              检查更新
            </button>
            {info?.pageUrl && (
              <a className="uga-btn-ghost px-3 py-1.5 text-[11px]" href={info.pageUrl} target="_blank" rel="noreferrer">
                Release 页面
              </a>
            )}
          </div>
        </div>

        {error && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
            {error}
          </p>
        )}

        {hasUpdate && info?.notes && (
          <details className="rounded-lg border bg-muted/20 p-3 text-[11px]">
            <summary className="cursor-pointer font-medium">v{latest} 更新说明</summary>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed text-muted-foreground">{info.notes}</p>
          </details>
        )}

        <div className="flex flex-wrap gap-x-5 gap-y-2 border-t pt-3 text-[11px] text-muted-foreground">
          <label className="flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" checked={autoCheck} onChange={() => void toggleAutoCheck()} className="h-3.5 w-3.5" />
            自动检查更新（每 48 小时问一次 GitHub）
          </label>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" checked={autoUpdate} onChange={() => void toggleAutoUpdate()} className="h-3.5 w-3.5" />
            有新版本时自动原地更新（打开本页时执行）
          </label>
        </div>
      </section>

      <section className="uga-card space-y-3 p-5">
        <div>
          <h2 className="flex items-center gap-1.5 text-base font-semibold">
            <ShieldCheck className="h-4 w-4 text-primary" /> 一键原地更新（解压安装推荐）
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            适用于「下载 zip 解压 → 加载已解压的扩展程序」的安装方式。授权一次扩展所在目录后，点一下就能自动下载 GitHub
            Release、校验版本与扩展 ID、覆盖写入同一目录并重新加载。扩展 ID 不变、目录不变，
            <span className="font-medium text-foreground">所有本地内容、知识库、AI Key 与操作暂存都会保留</span>。
          </p>
        </div>

        <div className="rounded-xl border bg-muted/20 p-3">
          {dir ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                <FolderOpen className="h-3.5 w-3.5 flex-shrink-0 text-primary" />
                <span className="min-w-0 truncate">
                  已授权目录：<span className="font-medium text-foreground">{dir.name}</span>
                  {dirInfo && <> · 目录内版本 v{dirInfo.version}</>}
                  <span className="ml-1 text-muted-foreground">
                    （写入权限：{dirPerm === 'granted' ? '已允许' : dirPerm === 'prompt' ? '需要重新点击授权' : '未知'}）
                  </span>
                </span>
              </span>
              <button className="uga-btn-secondary px-2.5 py-1 text-[11px]" onClick={() => void reauth()}>
                重新授权
              </button>
              <button className="uga-btn-secondary px-2.5 py-1 text-[11px]" onClick={() => void pickDir()} disabled={picking}>
                更换目录
              </button>
              <button className="uga-btn-ghost px-2 py-1 text-[11px]" onClick={() => void forgetDir()} disabled={busy}>
                <Trash2 className="h-3 w-3" /> 清除授权
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                className="uga-btn-secondary px-3 py-1.5 text-[11px]"
                onClick={() => void pickDir()}
                disabled={picking || !canPickDirectory()}
              >
                {picking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderOpen className="h-3.5 w-3.5" />}
                选择扩展安装目录
              </button>
              <span className="text-[11px] text-muted-foreground">
                选你当初加载扩展时选的那个文件夹（里面直接有 manifest.json）；只需要授权一次。
              </span>
            </div>
          )}
          {!canPickDirectory() && (
            <p className="mt-2 text-[11px] text-amber-700">当前浏览器不支持目录授权，请用新版 Chrome / Edge，或使用下方手动更新。</p>
          )}
        </div>

        {progress && (
          <div className="space-y-1 rounded-lg border border-primary/25 bg-primary/5 p-3 text-[11px]">
            <p className="flex items-center gap-1.5 font-medium text-primary">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              {progress.message}
            </p>
            {progress.phase === 'write' && progress.total ? (
              <div className="h-1.5 overflow-hidden rounded-full bg-primary/10">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${Math.min(100, (progress.loaded || 0) / progress.total * 100)}%` }}
                />
              </div>
            ) : null}
          </div>
        )}

        {done && (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-700">{done}</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {hasUpdate ? (
            <button
              className="uga-btn-primary px-4 py-2 text-xs"
              onClick={() => void runUpdate(true)}
              disabled={busy || !dir || !zip}
              title={!dir ? '请先授权扩展安装目录' : !zip ? 'Release 缺少 zip' : '下载新版本并覆盖写入扩展目录，自动重新加载'}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              {busy ? '更新中…' : `一键更新到 v${latest}`}
            </button>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              {checking ? '正在检查更新…' : '有新版本时这里会出现「一键更新」按钮。'}
            </span>
          )}
          {hasUpdate && !dir && (
            <span className="text-[11px] text-amber-700">先在上面「选择扩展安装目录」授权，再点一键更新。</span>
          )}
          {hasUpdate && dir && dirPerm !== 'granted' && (
            <span className="text-[11px] text-amber-700">重新加载浏览器后可能需要点一次「重新授权」。</span>
          )}
        </div>

        <p className="text-[10.5px] leading-relaxed text-muted-foreground">
          更新过程中不要关闭当前页面；写入完成后会自动 reload。若遇到权限弹窗，选「允许编辑文件」。
        </p>
      </section>

      <section className="uga-card space-y-2 p-5 text-[11px] leading-relaxed text-muted-foreground">
        <h2 className="text-base font-semibold text-foreground">手动更新（crx 拖拽 / 应用商店安装）</h2>
        <p>
          1. 下载 zip 解压覆盖到原来的扩展目录 → 打开 <span className="font-mono">chrome://extensions</span> 点「重新加载」；
          <br />
          2. 用 crx 的话，直接把这个文件拖进扩展管理页（同一扩展 ID 会被替换）；
          <br />
          3. 上架应用商店后，浏览器会自动更新，无需任何操作。
        </p>
        <div className="flex flex-wrap gap-1.5 pt-1">
          {zip && (
            <a className="uga-btn-secondary px-2.5 py-1.5 text-[11px]" href={zip.url} target="_blank" rel="noreferrer">
              <Download className="h-3.5 w-3.5" /> 下载 zip
            </a>
          )}
          {crx && (
            <a className="uga-btn-secondary px-2.5 py-1.5 text-[11px]" href={crx.url} target="_blank" rel="noreferrer">
              <Download className="h-3.5 w-3.5" /> 下载 crx
            </a>
          )}
        </div>
        <p>
          ⚠️ 全程<span className="font-medium text-foreground">不要点「移除」</span>：移除会清空本机数据与 API Key；覆盖 + 重新加载不会丢。
        </p>
      </section>
    </div>
  )
}
