import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ComposePage } from './pages/Compose'
import { SyncPage } from './pages/Sync'
import { InsightsPage } from './pages/Insights'
import { PlaceholderPage } from './pages/Placeholder'
import { ensureMigrated } from '../lib/db/migrations'
import { flushTelemetry, trackEvent } from '../lib/account/telemetry'
import { bindConsoleProgressListener, bindHandoffListener, useConsoleStore } from './lib/store'

export default function ConsoleApp() {
  const boot = useConsoleStore(state => state.boot)
  const refreshHistory = useConsoleStore(state => state.refreshHistory)

  useEffect(() => {
    bindConsoleProgressListener()
    bindHandoffListener()
    // 先把旧存储迁移成 ContentProject / PublishJob（失败也继续启动，下次重试）
    ensureMigrated()
      .catch(() => undefined)
      .finally(() => {
        boot().catch(() => {})
        trackEvent('app_open', { version: chrome.runtime.getManifest?.()?.version })
          .then(() => flushTelemetry())
          .catch(() => {})
      })
  }, [boot])

  // 后台可能在别的标签页完成同步，定期刷新记录
  useEffect(() => {
    const timer = setInterval(() => {
      refreshHistory().catch(() => {})
    }, 20000)
    return () => clearInterval(timer)
  }, [refreshHistory])

  return (
    <HashRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<ComposePage />} />
          <Route
            path="/knowledge"
            element={
              <PlaceholderPage
                title="知识库"
                milestone="M2"
                desc="品牌资料、品牌档案与生成内容资产将在这里统一管理，并接入每篇内容的引用与回报。"
              />
            }
          />
          <Route path="/publish" element={<SyncPage />} />
          <Route path="/growth" element={<InsightsPage />} />
          <Route
            path="/settings"
            element={
              <PlaceholderPage
                title="设置"
                milestone="M3 / M4"
                desc="平台账号、平台分组、官方鱼骨API 与算力、数据备份将统一收进这里。"
              />
            }
          />
          {/* v3 → v4 旧地址重定向：旧页面在后续里程碑替换，先保证绝不白屏 */}
          <Route path="/sync" element={<Navigate to="/publish" replace />} />
          <Route path="/compose" element={<Navigate to="/" replace />} />
          <Route path="/insights" element={<Navigate to="/growth" replace />} />
          <Route path="/history" element={<Navigate to="/publish" replace />} />
          <Route path="/failures" element={<Navigate to="/publish" replace />} />
          <Route path="/accounts" element={<Navigate to="/settings" replace />} />
          <Route path="/diagnostics" element={<Navigate to="/settings" replace />} />
          <Route path="/me" element={<Navigate to="/settings" replace />} />
          <Route path="/ai-chat" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </HashRouter>
  )
}
