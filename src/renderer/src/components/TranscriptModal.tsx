import { useMemo, useState } from 'react'
import { Check, Copy, Download, Search, Sparkles } from 'lucide-react'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import { fmtDuration, fmtTime } from '../lib/utils'
import { Badge, Button, Input, Modal, Segmented, Select, Tooltip } from './ui'

function Highlight({ text, q }: { text: string; q: string }) {
  if (!q.trim()) return <>{text}</>
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'))
  return (
    <>
      {parts.map((p, i) =>
        p.toLowerCase() === q.toLowerCase() ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>
      )}
    </>
  )
}

export default function TranscriptModal() {
  const viewer = useApp((s) => s.viewer)
  const close = useApp((s) => s.closeViewer)
  const collections = useApp((s) => s.collections)
  const refreshCollections = useApp((s) => s.refreshCollections)
  const toast = useApp((s) => s.toast)
  const [mode, setMode] = useState<'text' | 'timeline'>('text')
  const [q, setQ] = useState('')
  const [target, setTarget] = useState<string>('')
  const [copied, setCopied] = useState(false)

  const paragraphs = useMemo(() => {
    if (!viewer) return [] as { start: number; end: number; text: string }[]
    if (viewer.paragraphs?.length) return viewer.paragraphs
    // 老文稿只有纯文本，退化成按空行切
    return viewer.text
      .split('\n\n')
      .filter(Boolean)
      .map((text, i) => ({ start: -1 - i, end: 0, text }))
  }, [viewer])

  const sentences = useMemo(() => {
    if (!viewer) return []
    return viewer.sentences?.length ? viewer.sentences : viewer.segments
  }, [viewer])

  if (!viewer) return null

  /** 文档导入的文稿没有时间轴，界面要换一套说明，别再提"转写""停顿排版" */
  const isDoc = !viewer.durationSec && !!viewer.meta?.importFormat
  const desc = isDoc
    ? `${viewer.meta?.importFormat} 文档 · ${viewer.words} 字 · ${new Date(viewer.createdAt).toLocaleDateString('zh-CN')} 导入`
    : `${viewer.site ? viewer.site + ' · ' : ''}${viewer.meta?.author || '未知作者'} · ${fmtDuration(
        viewer.durationSec
      )} · ${viewer.words} 字 · ${viewer.engine || '平台字幕'}`

  const exportAs = async (fmt: 'md' | 'txt' | 'srt') => {
    const r = await api.transcripts.export(viewer.id, fmt)
    if (r.ok && r.path) {
      toast(`已导出：${r.path}`, 'ok')
      void api.shell.showItemInFolder(r.path)
    } else {
      toast(r.error || '导出失败', 'error')
    }
  }

  const copyAll = async () => {
    await navigator.clipboard.writeText(viewer.text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  const addTo = async (cid: string) => {
    if (!cid) return
    await api.collections.addItems(cid, [viewer.id])
    await refreshCollections()
    const c = collections.find((x) => x.id === cid)
    toast(`已加入《${c?.name || ''}》，索引将在下次提问时重建`, 'ok')
  }

  return (
    <Modal
      open={!!viewer}
      onOpenChange={(v) => !v && close()}
      title={viewer.title}
      desc={desc}
      footer={
        <>
          <div className="row" style={{ marginRight: 'auto' }}>
            <span className="hint">加入 IP 集</span>
            <Select
              value={target}
              onChange={(v) => {
                setTarget(v)
                void addTo(v)
              }}
              placeholder="选择 IP 集"
              width={180}
              options={collections.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
          <Button size="sm" icon={<Download size={13} />} onClick={() => void exportAs('md')}>
            导出 Markdown
          </Button>
          {!isDoc && (
            <Button size="sm" icon={<Download size={13} />} onClick={() => void exportAs('srt')}>
              导出字幕
            </Button>
          )}
          <Button size="sm" variant="primary" icon={copied ? <Check size={13} /> : <Copy size={13} />} onClick={copyAll}>
            {copied ? '已复制' : '复制全文'}
          </Button>
        </>
      }
    >
      <div className="row" style={{ marginBottom: 14, gap: 10 }}>
        <Segmented<'text' | 'timeline'>
          value={mode}
          onChange={setMode}
          options={[
            { value: 'text', label: '整理稿' },
            { value: 'timeline', label: `逐句 ${sentences.length}` }
          ]}
        />
        <div style={{ position: 'relative', flex: 1, maxWidth: 300 }}>
          <Search
            size={14}
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)' }}
          />
          <Input
            placeholder="在文稿中搜索…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ paddingLeft: 32 }}
          />
        </div>
        <span className="hint">{paragraphs.length} 段</span>
        <div className="spacer" />
        {isDoc ? (
          <Badge tone="default">文档原文 · 无时间轴</Badge>
        ) : (
          <Tooltip content="按停顿分段：停顿 ≥1.2 秒换段，≥0.45 秒断句，≥0.22 秒断句读">
            <span>
              <Badge tone="accent">
                <Sparkles size={10} /> AI 转写 · 停顿排版
              </Badge>
            </span>
          </Tooltip>
        )}
      </div>

      {mode === 'text' ? (
        <div className="transcript-body">
          {paragraphs
            .filter((p) => !q || p.text.includes(q))
            .map((p, i) => (
              <div className="para" key={i}>
                {p.start >= 0 && <span className="para-time">{fmtTime(p.start)}</span>}
                <p className="para-text">
                  <Highlight text={p.text} q={q} />
                </p>
              </div>
            ))}
        </div>
      ) : (
        <div className="seg-list">
          {sentences
            .filter((s) => !q || s.text.includes(q))
            .map((s, i) => (
              <div className="seg-row" key={i}>
                <span className="seg-time">{fmtTime(s.start)}</span>
                <span>
                  <Highlight text={s.text} q={q} />
                </span>
              </div>
            ))}
        </div>
      )}
    </Modal>
  )
}
