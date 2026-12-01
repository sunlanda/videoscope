import {
  BookOpen,
  BrainCircuit,
  FolderInput,
  Github,
  Library,
  Link2,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  Sparkles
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

  const running = tasks.filter((t) => t.status === 'running' || t.status === 'queued').length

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
        {collapsed ? (
          <Tooltip content="技术文档">
            <button className="github-link docs-link" onClick={() => void api.app.openDocs()} aria-label="技术文档">
              <BookOpen size={15} />
            </button>
          </Tooltip>
        ) : (
          <button className="github-link docs-link" onClick={() => void api.app.openDocs()}>
            <BookOpen size={15} />
            <span>技术文档</span>
          </button>
        )}

        {collapsed ? (
          <Tooltip content="欢迎点赞支持一下～">
            <a className="github-link" href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="欢迎点赞支持一下～">
              <Github size={15} />
            </a>
          </Tooltip>
        ) : (
          <a className="github-link" href={GITHUB_URL} target="_blank" rel="noreferrer">
            <Github size={15} />
            <span>欢迎点赞支持一下～</span>
          </a>
        )}
        {!collapsed && (
          <div className="row" style={{ padding: '0 8px', color: 'var(--text-3)', fontSize: 10.5 }}>
            <Sparkles size={11} />
            <span>主题与引擎状态已移到「设置」</span>
          </div>
        )}
      </div>
    </aside>
  )
}
