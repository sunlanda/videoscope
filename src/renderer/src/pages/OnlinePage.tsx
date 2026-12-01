import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  CheckSquare,
  Download,
  Link2,
  ListVideo,
  Radar,
  Sparkles,
  Square,
  Subtitles,
  Wand2
} from 'lucide-react'
import type { TaskCreateInput } from '@shared/types'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import TaskCard from '../components/TaskCard'
import { Badge, Button, Empty, Switch, Textarea } from '../components/ui'

const SITES = ['哔哩哔哩', '抖音', '小红书', 'YouTube', 'm3u8 直链']

export default function OnlinePage() {
  const [text, setText] = useState('')
  const [expanded, setExpanded] = useState<TaskCreateInput[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const tasks = useApp((s) => s.tasks)
  const settings = useApp((s) => s.settings)
  const createTasks = useApp((s) => s.createTasks)
  const toast = useApp((s) => s.toast)
  const saveSettings = useApp((s) => s.saveSettings)
  const setPage = useApp((s) => s.setPage)

  const online = useMemo(() => tasks.filter((t) => t.kind === 'online'), [tasks])
  const urls = text
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//i.test(s))

  const submit = async () => {
    if (!urls.length) {
      toast('请先粘贴视频链接', 'error')
      return
    }
    await createTasks(urls.map((u) => ({ kind: 'online' as const, source: u })))
    toast(`已加入 ${urls.length} 个链接`, 'ok')
    setText('')
  }

  const doExpand = async () => {
    const url = urls[0]
    if (!url) {
      toast('请先粘贴一个合辑 / 多 P 视频链接', 'error')
      return
    }
    setBusy(true)
    try {
      const r = await api.tasks.expand(url)
      if (!r.ok) {
        toast(r.error || '合辑解析失败', 'error')
        return
      }
      setExpanded(r.items)
      setSelected(new Set(r.items.map((i) => i.source + i.title)))
      if (r.items.length === 1) toast('该链接不是合辑，可直接加入队列', 'info')
      else toast(`发现 ${r.items.length} 个视频`, 'ok')
    } finally {
      setBusy(false)
    }
  }

  const addExpanded = async () => {
    if (!expanded) return
    const items = expanded.filter((i) => selected.has(i.source + i.title))
    if (!items.length) return
    await createTasks(items)
    toast(`已加入 ${items.length} 个视频`, 'ok')
    setExpanded(null)
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>在线解析</h1>
          <p>粘贴 B 站 / 抖音 / 小红书 / YouTube 链接，先尝试读取平台字幕；没有字幕再下载音频做识别。合辑可批量展开。</p>
        </div>
        <div className="head-actions">
          <Button icon={<Link2 size={15} />} onClick={() => setPage('settings')}>
            登录 Cookie
          </Button>
        </div>
      </header>

      <div className="card card-pad">
        <div className="row" style={{ marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
          {SITES.map((s) => (
            <Badge key={s} tone={s === 'm3u8 直链' ? 'accent' : 'default'}>
              {s}
            </Badge>
          ))}
          <span className="hint" style={{ marginLeft: 4 }}>
            一行一个链接，支持混贴
          </span>
        </div>

        <div className="url-box">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'https://www.bilibili.com/video/BV1xxxxxxxxx\nhttps://www.xiaohongshu.com/explore/xxxxxxx\nhttps://xxx.com/live/index.m3u8'}
            style={{ minHeight: 100, fontFamily: 'var(--mono)', fontSize: 12.5 }}
          />
        </div>

        <div className="row" style={{ marginTop: 12, flexWrap: 'wrap', gap: 10 }}>
          <Button variant="primary" icon={<Download size={15} />} onClick={submit} disabled={!urls.length}>
            加入队列{urls.length > 1 ? `（${urls.length}）` : ''}
          </Button>
          <Button icon={<ListVideo size={15} />} onClick={doExpand} loading={busy}>
            解析合辑 / 多 P
          </Button>
          <div className="spacer" />
          <div className="row" style={{ gap: 8 }}>
            <Subtitles size={14} style={{ color: 'var(--text-3)' }} />
            <span className="hint">优先使用平台字幕</span>
            <Switch
              checked={settings.online.preferSubtitle}
              onCheckedChange={(v) => void saveSettings({ online: { ...settings.online, preferSubtitle: v } })}
            />
          </div>
        </div>
      </div>

      {expanded && expanded.length > 1 && (
        <motion.div className="card card-pad mt14" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <div className="section-head" style={{ marginBottom: 10 }}>
            <h3 className="section-title">
              <Wand2 size={14} /> 合辑内容
              <span className="count-pill">{expanded.length}</span>
            </h3>
            <div className="row">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSelected(new Set(expanded.map((i) => i.source + i.title)))}
              >
                全选
              </Button>
              <Button size="sm" variant="primary" onClick={addExpanded} disabled={!selected.size}>
                加入队列（{selected.size}）
              </Button>
            </div>
          </div>
          <div style={{ maxHeight: 260, overflowY: 'auto' }}>
            {expanded.map((item) => {
              const key = item.source + item.title
              const on = selected.has(key)
              return (
                <button
                  key={key}
                  className="list-item"
                  style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                  onClick={() => {
                    const next = new Set(selected)
                    on ? next.delete(key) : next.add(key)
                    setSelected(next)
                  }}
                >
                  {on ? <CheckSquare size={15} style={{ color: 'var(--accent)' }} /> : <Square size={15} className="muted" />}
                  <div style={{ minWidth: 0 }}>
                    <div className="ellipsis" style={{ fontSize: 13, fontWeight: 550 }}>
                      {item.title}
                    </div>
                    <div className="hint ellipsis">{item.meta?.playlistTitle || item.source}</div>
                  </div>
                </button>
              )
            })}
          </div>
        </motion.div>
      )}

      <div className="section">
        <div className="section-head">
          <h2 className="section-title">
            <Radar size={15} /> 在线任务
            <span className="count-pill">{online.length}</span>
          </h2>
          {!settings.online.cookieFile && !settings.online.cookieBrowser && (
            <span className="hint row" style={{ gap: 4 }}>
              <Sparkles size={11} /> 高清晰度 / 会员内容需要 Cookie
            </span>
          )}
        </div>

        {online.length === 0 ? (
          <Empty
            icon={<Link2 size={20} />}
            title="还没有在线任务"
            desc="贴一个 B 站访谈链接试试：如果该视频有 CC 字幕，会直接抓取，几秒就能出文稿；没有字幕则自动下载音频并识别。"
          />
        ) : (
          online.map((t, i) => <TaskCard key={t.id} task={t} index={i} />)
        )}
      </div>

      <div className="card card-pad mt18">
        <div className="card-title">
          <Sparkles size={14} /> 小提示
        </div>
        <div className="hint" style={{ marginTop: 6, lineHeight: 1.9 }}>
          · m3u8 / mp4 直链会绕过 yt-dlp，直接用 ffmpeg 边拉边转，适合直播回放与私有 CDN。<br />
          · 抖音、小红书的部分链接需要登录态：在设置里选择浏览器读取 Cookie 或指定 cookies.txt。<br />
          · 合辑展开只会枚举列表，不会立即下载；勾选后再入队，避免一次拉几百个视频。
        </div>
      </div>
    </div>
  )
}
