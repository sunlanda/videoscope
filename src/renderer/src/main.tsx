import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import { api } from './lib/api'
import './styles/global.css'

/**
 * 全局兜底：逃出 React 边界的异常也要留下痕迹。
 * 之前这些错误只打在 DevTools 里，用户看到的就是一片白，什么线索都没有。
 */
window.addEventListener('error', (e) => {
  api.app.reportError({
    level: 'error',
    scope: 'window',
    message: e.message || 'unknown error',
    stack: e.error instanceof Error ? e.error.stack : undefined,
    extra: { source: e.filename, line: e.lineno, column: e.colno }
  })
})

window.addEventListener('unhandledrejection', (e) => {
  const reason = e.reason
  api.app.reportError({
    level: 'error',
    scope: 'promise',
    message: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined
  })
})

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <React.StrictMode>
      <ErrorBoundary scope="app">
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  )
}

// 挂载成功：撤掉 index.html 里的启动兜底
;(window as unknown as { __vsMounted?: boolean }).__vsMounted = true
const bootTimer = (window as unknown as { __vsBootTimer?: number }).__vsBootTimer
if (bootTimer) clearTimeout(bootTimer)
document.getElementById('boot-fallback')?.remove()
