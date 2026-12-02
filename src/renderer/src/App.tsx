import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import Sidebar from './components/Sidebar'
import ErrorBoundary from './components/ErrorBoundary'
import { TooltipProvider } from './components/ui'
import TranscriptModal from './components/TranscriptModal'
import { useApp } from './lib/store'
import { api } from './lib/api'
import { isMediaPath } from './lib/media'
import { cn } from './lib/utils'
import LocalPage from './pages/LocalPage'
import OnlinePage from './pages/OnlinePage'
import LibraryPage from './pages/LibraryPage'
import KnowledgePage from './pages/KnowledgePage'
import SettingsPage from './pages/SettingsPage'

const PAGES = {
  local: LocalPage,
  online: OnlinePage,
  library: LibraryPage,
  kb: KnowledgePage,
  settings: SettingsPage
}

export default function App() {
  const ready = useApp((s) => s.ready)
  const page = useApp((s) => s.page)
  const sidebarCollapsed = useApp((s) => s.sidebarCollapsed)
  const init = useApp((s) => s.init)
  const toasts = useApp((s) => s.toasts)
  const dismiss = useApp((s) => s.dismissToast)
  const createTasks = useApp((s) => s.createTasks)
  const refreshTasks = useApp((s) => s.refreshTasks)
  const setPage = useApp((s) => s.setPage)
  const toast = useApp((s) => s.toast)

  useEffect(() => {
    void init()
  }, [init])

  /** 初始化超过 12 秒还没好，给个出口，避免一直卡在「正在加载本地数据」 */
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    if (ready) return
    const t = setTimeout(() => setStuck(true), 12_000)
    return () => clearTimeout(t)
  }, [ready])

  /** 原生菜单「文件 → 导入视频或音频」：选完直接入队并切到本地解析 */
  useEffect(() => {
    const off = api.app.onMenuImport(async (paths) => {
      const valid = paths.filter(isMediaPath)
      if (!valid.length) {
        toast('没有可识别的音视频文件', 'error')
        return
      }
      setPage('local')
      await createTasks(valid.map((p) => ({ kind: 'local' as const, source: p })))
      await refreshTasks()
      toast(`已加入 ${valid.length} 个任务`, 'ok')
    })
    return off
  }, [createTasks, refreshTasks, setPage, toast])

  const Page = PAGES[page]

  return (
    <TooltipProvider>
    <div className={cn('shell', sidebarCollapsed && 'shell-collapsed')}>
      <Sidebar />
      <main className="main">
        <AnimatePresence mode="wait">
          <motion.div
            key={page}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* 单页出错只坏这一页，不再整窗白屏 */}
            <ErrorBoundary scope={page}>
              <Page />
            </ErrorBoundary>
          </motion.div>
        </AnimatePresence>
      </main>

      <TranscriptModal />

      <div className="toast-layer">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              className={cn('toast', t.type)}
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 20, scale: 0.97 }}
              transition={{ duration: 0.2 }}
              onClick={() => dismiss(t.id)}
            >
              <span className="ico">
                {t.type === 'ok' ? (
                  <CheckCircle2 size={15} />
                ) : t.type === 'error' ? (
                  <AlertCircle size={15} />
                ) : (
                  <Info size={15} />
                )}
              </span>
              <span style={{ flex: 1 }}>{t.text}</span>
              <X size={13} style={{ opacity: 0.4, marginTop: 2 }} />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {!ready && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            background: 'var(--bg)',
            zIndex: 100
          }}
        >
          <div className="col" style={{ alignItems: 'center', gap: 10 }}>
            <div className="brand-mark" style={{ width: 46, height: 46, borderRadius: 14 }}>
              <span className="brand-logo" />
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-2)' }}>正在加载本地数据…</div>
            {stuck && (
              <div className="col" style={{ alignItems: 'center', gap: 10, marginTop: 6 }}>
                <div style={{ fontSize: 12, color: 'var(--text-3)', maxWidth: 320, textAlign: 'center', lineHeight: 1.7 }}>
                  比平时慢了不少。可能是数据目录不可写，或上次异常退出留下了锁。
                  重新加载通常就能恢复，任务和文稿都不会丢。
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-primary" onClick={() => window.location.reload()}>
                    重新加载界面
                  </button>
                  <button className="btn" onClick={() => void api.app.openLogs()}>
                    打开日志
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
    </TooltipProvider>
  )
}
