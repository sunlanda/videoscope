import React from 'react'
import { AlertTriangle, Copy, FolderOpen, RefreshCw, RotateCw } from 'lucide-react'
import { api } from '../lib/api'

/**
 * 页面级错误边界。
 *
 * 之前任何一个页面在渲染时抛异常，React 18 会把整棵组件树卸载 —— 表现就是
 * 「窗口还在、菜单能点、内容区一片白」。这里把每个页面单独包起来：
 * 出错只坏这一个页面，并给出重试 / 重载 / 看日志的出口。
 */

interface Props {
  children: React.ReactNode
  /** 出错位置标识，写进日志方便定位是哪一页 */
  scope?: string
}

interface State {
  error: Error | null
  copied: boolean
}

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, copied: false }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    api.app.reportError({
      level: 'error',
      scope: this.props.scope || 'page',
      message: error.message || String(error),
      stack: error.stack,
      extra: { componentStack: info.componentStack }
    })
  }

  private reset = (): void => {
    this.setState({ error: null, copied: false })
  }

  private reload = (): void => {
    window.location.reload()
  }

  private copy = async (): Promise<void> => {
    const { error } = this.state
    const text = [
      `VideoScope ${window.navigator.userAgent}`,
      `scope: ${this.props.scope || 'page'}`,
      `message: ${error?.message || ''}`,
      `stack:\n${error?.stack || ''}`
    ].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      this.setState({ copied: true })
      setTimeout(() => this.setState({ copied: false }), 1800)
    } catch {
      /* 剪贴板不可用时静默失败，用户还能用「打开日志」 */
    }
  }

  render(): React.ReactNode {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div
        style={{
          display: 'grid',
          placeItems: 'center',
          minHeight: '60vh',
          padding: '48px 24px'
        }}
      >
        <div
          style={{
            maxWidth: 560,
            width: '100%',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 14,
            padding: '26px 26px 20px',
            boxShadow: 'var(--shadow-m)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <span
              style={{
                display: 'grid',
                placeItems: 'center',
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'var(--danger-soft)',
                color: 'var(--danger)'
              }}
            >
              <AlertTriangle size={18} />
            </span>
            <div>
              <div style={{ fontSize: 15, fontWeight: 600 }}>这个页面出了点问题</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                其他功能不受影响，可以换个页面继续用
              </div>
            </div>
          </div>

          <pre
            style={{
              margin: '12px 0 16px',
              padding: '10px 12px',
              maxHeight: 160,
              overflow: 'auto',
              fontSize: 11.5,
              lineHeight: 1.55,
              color: 'var(--text-2)',
              background: 'var(--panel-2)',
              border: '1px solid var(--border)',
              borderRadius: 9,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word'
            }}
          >
            {error.message || String(error)}
            {'\n'}
            {(error.stack || '').split('\n').slice(1, 5).join('\n')}
          </pre>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button className="btn btn-primary" onClick={this.reset}>
              <RefreshCw size={13} /> 重试
            </button>
            <button className="btn" onClick={this.reload}>
              <RotateCw size={13} /> 重新加载界面
            </button>
            <button className="btn" onClick={() => void api.app.openLogs()}>
              <FolderOpen size={13} /> 打开日志
            </button>
            <button className="btn" onClick={() => void this.copy()}>
              <Copy size={13} /> {this.state.copied ? '已复制' : '复制错误'}
            </button>
          </div>

          <div style={{ marginTop: 12, fontSize: 11, color: 'var(--text-3)', lineHeight: 1.6 }}>
            把日志文件夹里的 <code>main-*.log</code> 发给开发者，可以定位具体原因。转写任务在后台继续，不会丢。
          </div>
        </div>
      </div>
    )
  }
}
