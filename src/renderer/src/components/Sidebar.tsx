import {
  BookOpen,
  BrainCircuit,
  FolderInput,
  Github,
  Library,
  Link2,
  PanelLeftClose,
  PanelLeftOpen,
  Puzzle,
  Settings2
} from 'lucide-react'
import { api } from '../lib/api'
import { useApp, type PageKey } from '../lib/store'
import { cn } from '../lib/utils'
import { Tooltip } from './ui'

/** 点开后是项目主页；换仓库时只改这一行 */
const GITHUB_URL = 'https://github.com/sunlanda/videoscope'

const NAV: { key: PageKey; label: string; icon: React.ReactNode; group: string }[] = [
  { key: 'local', label: '本地解析', icon: <FolderInput size={16} />, group: '解析' },
  { key: 'online', label: '在线解析', icon: <Link2 size={16} />, group: '解析' },
  { key: 'library', label: '文稿库', icon: <Library size={16} />, group: '知识' },
  { key: 'kb', label: 'IP 知识库', icon: <BrainCircuit size={16} />, group: '知识' },
  { key: 'settings', label: '设置', icon: <Settings2 size={16} />, group: '系统' }
]

const GROUPS = ['解析', '知识', '系统']

export default function Sidebar() {
  const page = useApp((s) => s.page)
  const setPage = useApp((s) => s.setPage)
  const collapsed = useApp((s) => s.sidebarCollapsed)
  const toggleSidebar = useApp((s) => s.toggleSidebar)
  const tasks = useApp((s) => s.tasks)
  const transcripts = useApp((s) => s.transcripts)
  const collections = useApp((s) => s.collections)
  const toast = useApp((s) => s.toast)

  const running = tasks.filter((t) => t.status === 'running' || t.status === 'queued').length

  /** 浏览器插件：把随包的扩展 zip 另存出来，用户解压后「加载已解压的扩展程序」即可 */
  const downloadExtension = async (): Promise<void> => {
    const r = await api.app.downloadExtension()
    if (r.ok) {
      toast('插件已保存，解压后在 chrome://extensions 里加载', 'ok')
    } else if (!r.canceled) {
      toast(r.error || '插件导出失败', 'error')
    }
  }

  return (
    <aside className={cn('sidebar', collapsed && 'collapsed')}>
      <div className="brand">
        {collapsed ? (
          <Tooltip content="展开侧栏">
            <div className="brand-mark" onClick={toggleSidebar}>
              <span className="brand-logo" />
            </div>
          </Tooltip>
        ) : (
          <div className="brand-mark">
            <span className="brand-logo" />
          </div>
        )}
        {!collapsed && (
          <div className="brand-text">
            <div className="brand-name">VideoScope</div>
            <div className="brand-sub">音视频 → 文稿 → 洞察</div>
          </div>
        )}
        <Tooltip content={collapsed ? '展开侧栏' : '收起侧栏'}>
          <button className="side-toggle" onClick={toggleSidebar} aria-label={collapsed ? '展开侧栏' : '收起侧栏'}>
            {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
          </button>
        </Tooltip>
      </div>

      <nav className="nav">
        {GROUPS.map((g, gi) => (
          <div className="nav-group" key={g}>
            {gi > 0 && (collapsed ? <div className="nav-sep" /> : <div className="nav-label">{g}</div>)}
            {NAV.filter((n) => n.group === g).map((item) => {
              const badge =
                item.key === 'library' && transcripts.length > 0
                  ? String(transcripts.length)
                  : item.key === 'kb' && collections.length > 0
                    ? String(collections.length)
                    : item.key === 'local' && running > 0
                      ? String(running)
                      : null

              const button = (
                <button
                  key={item.key}
                  className={cn('nav-item', page === item.key && 'active')}
                  onClick={() => setPage(item.key)}
                >
                  {item.icon}
                  {!collapsed && <span className="nav-text">{item.label}</span>}
                  {badge && !collapsed && <span className="count-pill">{badge}</span>}
                  {badge && collapsed && <span className="nav-dot" />}
                </button>
              )

              return collapsed ? (
                <Tooltip key={item.key} content={item.label}>
                  {button}
                </Tooltip>
              ) : (
                button
              )
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <div className="foot-links">
          {collapsed ? (
            <Tooltip content="技术文档">
              <button
                className="foot-link icon-only"
                onClick={() => void api.app.openDocs()}
                aria-label="技术文档"
              >
                <BookOpen size={15} />
              </button>
            </Tooltip>
          ) : (
            <button className="foot-link" onClick={() => void api.app.openDocs()}>
              <BookOpen size={14} />
              <span>技术文档</span>
            </button>
          )}

          {collapsed ? (
            <Tooltip content="下载浏览器插件">
              <button
                className="foot-link icon-only"
                onClick={() => void downloadExtension()}
                aria-label="下载浏览器插件"
              >
                <Puzzle size={15} />
              </button>
            </Tooltip>
          ) : (
            <button className="foot-link" onClick={() => void downloadExtension()}>
              <Puzzle size={14} />
              <span>浏览器插件</span>
            </button>
          )}
        </div>

        {/* 点赞支持只保留一个图标，文字放在 hover 提示里 */}
        <div className="foot-meta">
          <Tooltip content="欢迎点赞支持一下～">
            <a
              className="foot-github"
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="欢迎点赞支持一下～"
            >
              <Github size={14} />
            </a>
          </Tooltip>
        </div>
      </div>
    </aside>
  )
}
