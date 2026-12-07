import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  FileText,
  Film,
  FolderOpen,
  Link2,
  RotateCw,
  Trash2,
  X
} from 'lucide-react'
import type { MediaTask, TaskStage } from '@shared/types'
import { platformOf } from '@shared/platform'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import { cn, fmtClock, fmtDuration, fmtRelative } from '../lib/utils'
import { Badge, Button, IconButton, ProgressBar } from './ui'

const STAGE_LABEL: Record<TaskStage, string> = {
  idle: '等待中',
  probe: '解析元信息',
  subtitle: '获取平台字幕',
  download: '下载音频',
  extract: '提取音轨',
  transcribe: '语音识别',
  save: '整理文稿'
}

const STATUS_LABEL: Record<MediaTask['status'], string> = {
  queued: '排队中',
  running: '解析中',
  done: '已完成',
  error: '失败',
  canceled: '已取消'
}

export default function TaskCard({ task, index = 0 }: { task: MediaTask; index?: number }) {
  const [showLogs, setShowLogs] = useState(false)
  const [thumb, setThumb] = useState<string | null>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const openViewer = useApp((s) => s.openViewer)
  const toast = useApp((s) => s.toast)
  const platform = platformOf(task.site, task.kind === 'online' ? task.source : undefined)

  useEffect(() => {
    if (task.kind !== 'online' && !task.poster) return
    let alive = true
    void api.tasks.thumb(task.id).then((d) => {
      if (alive && d) setThumb(d)
    })
    return () => {
      alive = false
    }
  }, [task.id, task.poster, task.kind])

  useEffect(() => {
    if (showLogs && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [task.logs.length, showLogs])

  const active = task.status === 'running' || task.status === 'queued'
  const pct = task.progress === null ? null : Math.round((task.progress || 0) * 100)

  /** 打开源文件所在的系统文件夹；文件被清理过就告诉用户去哪找回来 */
  const revealSource = async () => {
    const info = await api.tasks.sourceFile(task.id)
    if (info.exists && info.path) {
      await api.shell.showItemInFolder(info.path)
      return
    }
    toast('源文件已被清理。设置 → 通用 → 打开「保留下载的音频」后，之后的下载会留在本机', 'info')
  }

  return (
    <motion.div
      className="task"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay: Math.min(index * 0.03, 0.2), ease: [0.22, 1, 0.36, 1] }}
      layout
    >
      <div className="task-head">
        <div className="task-poster" style={{ background: `linear-gradient(140deg, ${platform.color}33, ${platform.color}12)` }}>
          {thumb ? (
            <img src={thumb} alt="" loading="lazy" />
          ) : (
            <span className="poster-letter" style={{ color: platform.color }}>
              {platform.letter}
            </span>
          )}
          <span className="platform-badge" style={{ background: platform.color, color: platform.text }}>
            {platform.letter}
          </span>
        </div>

        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="task-title" title={task.source}>
            <span className={cn('status-dot', task.status)} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            {task.title}
          </div>
          <div className="task-meta">
            <span className="row" style={{ gap: 4 }}>
              {task.kind === 'online' ? <Link2 size={11} /> : <Film size={11} />}
              {task.kind === 'online' ? task.site || '在线视频' : '本地文件'}
            </span>
            {!!task.durationSec && (
              <>
                <span>·</span>
                <span className="mono">{fmtDuration(task.durationSec)}</span>
              </>
            )}
            {task.engine && (
              <>
                <span>·</span>
                <span>{task.engine}</span>
              </>
            )}
            <span>·</span>
            <span>{fmtRelative(task.createdAt)}</span>
          </div>
        </div>

        {task.status === 'running' && <Badge tone="accent">{STAGE_LABEL[task.stage]}</Badge>}
        {task.status === 'queued' && <Badge>排队中</Badge>}
        {task.status === 'done' && (
          <Badge tone="ok">
            <CheckCircle2 size={11} /> 完成
          </Badge>
        )}
        {task.status === 'error' && (
          <Badge tone="danger">
            <AlertCircle size={11} /> 失败
          </Badge>
        )}
        {task.status === 'canceled' && <Badge>已取消</Badge>}

        {task.status === 'done' && task.transcriptId && (
          <Button size="sm" variant="soft" icon={<FileText size={13} />} onClick={() => openViewer(task.transcriptId!)}>
            文稿
          </Button>
        )}
        {active ? (
          <IconButton label="取消任务" onClick={() => void api.tasks.cancel(task.id)}>
            <X size={15} />
          </IconButton>
        ) : (
          <>
            <IconButton
              label="重新解析"
              onClick={async () => {
                await api.tasks.retry(task.id)
                toast('已重新排队', 'info')
              }}
            >
              <RotateCw size={14} />
            </IconButton>
            <IconButton
              label="移除记录"
              onClick={async () => {
                await api.tasks.remove(task.id)
              }}
            >
              <Trash2 size={14} />
            </IconButton>
          </>
        )}
      </div>

      {(active || task.status === 'error') && (
        <div className="task-body">
          <div className="task-status-line">
            <span className="ellipsis">
              {task.status === 'error' ? task.error || '解析失败' : task.message || STATUS_LABEL[task.status]}
            </span>
            {pct !== null && <span className="pct">{pct}%</span>}
          </div>
          <ProgressBar value={task.status === 'queued' ? 0 : task.progress} />
        </div>
      )}

      <div className="task-foot">
        <button className="btn btn-ghost btn-sm" onClick={() => setShowLogs((v) => !v)} style={{ paddingLeft: 6 }}>
          <ChevronDown
            size={13}
            style={{ transform: showLogs ? 'rotate(0deg)' : 'rotate(-90deg)', transition: 'transform .2s' }}
          />
          运行日志
          <span className="count-pill">{task.logs.length}</span>
        </button>
        <div className="spacer" />
        {task.startedAt && task.finishedAt && (
          <span className="muted" style={{ fontSize: 11 }}>
            耗时 {(() => {
              const sec = Math.max(1, Math.round((task.finishedAt! - task.startedAt!) / 1000))
              return sec >= 90 ? `${Math.round(sec / 60)} 分钟` : `${sec} 秒`
            })()}
          </span>
        )}
        {task.status === 'running' && (
          <span className="muted row" style={{ fontSize: 11, gap: 4 }}>
            <Clock size={11} /> {task.startedAt ? `${Math.max(0, Math.round((Date.now() - task.startedAt) / 1000))}s` : ''}
          </span>
        )}
        {task.sourceFile && (
          <Button size="sm" variant="ghost" icon={<FolderOpen size={12} />} onClick={() => void revealSource()}>
            查看源文件
          </Button>
        )}
        {task.kind === 'online' && (
          <Button
            size="sm"
            variant="ghost"
            icon={<Download size={12} />}
            onClick={() => void api.shell.openExternal(task.source)}
          >
            打开原链接
          </Button>
        )}
      </div>

      {showLogs && (
        <div className="logs" ref={logRef}>
          {task.logs.length === 0 && <div className="muted">暂无日志</div>}
          {task.logs.map((l, i) => (
            <div key={i} className={cn('log-line', l.level)}>
              <span className="log-time">{fmtClock(l.t)}</span>
              <span>{l.text}</span>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  )
}
