import { useEffect } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import Sidebar from './components/Sidebar'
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
            <Page />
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
          </div>
        </div>
      )}
    </div>
    </TooltipProvider>
  )
}
