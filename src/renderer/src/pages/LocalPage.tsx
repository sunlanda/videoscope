import { useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowRight,
  CheckCircle2,
  FolderOpen,
  Inbox,
  Layers,
  ListChecks,
  Mic,
  Sparkles,
  UploadCloud
} from 'lucide-react'
import type { TaskCreateInput } from '@shared/types'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import { cn } from '../lib/utils'
import TaskCard from '../components/TaskCard'
import { Button, Empty, Stat } from '../components/ui'

const ACCEPT = ['.mp4', '.mov', '.mkv', '.avi', '.webm', '.flv', '.m4v', '.ts', '.mp3', '.m4a', '.wav', '.flac', '.aac', '.ogg', '.opus']

export default function LocalPage() {
  const [drag, setDrag] = useState(false)
  const tasks = useApp((s) => s.tasks)
  const transcripts = useApp((s) => s.transcripts)
  const settings = useApp((s) => s.settings)
  const engines = useApp((s) => s.engines)
  const createTasks = useApp((s) => s.createTasks)
  const toast = useApp((s) => s.toast)
  const setPage = useApp((s) => s.setPage)
  const dropRef = useRef<HTMLDivElement>(null)

  const local = useMemo(() => tasks.filter((t) => t.kind === 'local'), [tasks])
  const running = local.filter((t) => t.status === 'running').length
  const queued = local.filter((t) => t.status === 'queued').length
  const done = local.filter((t) => t.status === 'done').length

  const enqueue = async (paths: string[]) => {
    const valid = paths.filter((p) => ACCEPT.some((e) => p.toLowerCase().endsWith(e)))
    if (!valid.length) {
      toast('没有可识别的音视频文件', 'error')
      return
    }
    const inputs: TaskCreateInput[] = valid.map((p) => ({ kind: 'local' as const, source: p }))
    await createTasks(inputs)
    toast(`已加入 ${valid.length} 个任务`, 'ok')
  }

  const pick = async () => {
    const paths = await api.dialog.pickMedia()
    if (paths.length) await enqueue(paths)
  }

  const noAsr =
    !!engines &&
    !engines.whispercpp.ok &&
    !engines.fasterwhisper.ok &&
    !settings.whisper.apiKey

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>本地解析</h1>
          <p>把访谈、演讲、播客拖进来，自动抽音轨 + 语音识别，输出带时间轴的文稿。</p>
        </div>
        <div className="head-actions">
          <Button icon={<Layers size={15} />} onClick={() => setPage('library')}>
            文稿库
          </Button>
          <Button variant="primary" icon={<UploadCloud size={15} />} onClick={pick}>
            导入文件
          </Button>
        </div>
      </header>

      <div className="stat-grid">
        <Stat icon={<Inbox size={17} />} value={queued} label="排队等待" />
        <Stat icon={<Mic size={17} />} value={running} label="正在识别" />
        <Stat icon={<CheckCircle2 size={17} />} value={done} label="本次完成" />
      </div>

      {noAsr && (
        <div
          className="card card-pad"
          style={{ marginBottom: 16, borderColor: 'var(--warn)', background: 'var(--warn-soft)' }}
        >
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <Sparkles size={16} style={{ color: 'var(--warn)', marginTop: 2 }} />
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 650, fontSize: 13 }}>还没有可用的语音识别引擎</div>
              <div className="hint">
                macOS 可执行 <span className="mono">brew install whisper-cpp</span> 后在设置里下载模型；也可以配置远程 ASR API。
              </div>
            </div>
            <Button size="sm" onClick={() => setPage('settings')} icon={<ArrowRight size={13} />}>
              去配置
            </Button>
          </div>
        </div>
      )}

      <motion.div
        ref={dropRef}
        className={cn('dropzone', drag && 'drag')}
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={async (e) => {
          e.preventDefault()
          setDrag(false)
          const files = Array.from(e.dataTransfer.files || [])
          const paths = files.map((f) => api.dialog.pathForFile(f)).filter(Boolean)
          if (paths.length) await enqueue(paths)
        }}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="dz-icon">
          <UploadCloud size={24} />
        </div>
        <div className="dz-title">拖入文件，或点击选择（支持多选）</div>
        <div className="dz-sub">视频与音频混选也可以，任务会按队列并发处理</div>
        <div className="row" style={{ justifyContent: 'center' }}>
          <Button variant="primary" icon={<FolderOpen size={15} />} onClick={pick}>
            选择文件
          </Button>
        </div>
        <div className="chips">
          {ACCEPT.map((e) => (
            <span className="chip" key={e}>
              {e}
            </span>
          ))}
        </div>
      </motion.div>

      <div className="section">
        <div className="section-head">
          <h2 className="section-title">
            <ListChecks size={15} /> 解析队列
            <span className="count-pill">{local.length}</span>
          </h2>
          <div className="row">
            <span className="hint">并发数：{settings.concurrency}</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await api.tasks.clearFinished()
                await useApp.getState().refreshTasks()
              }}
            >
              清理记录
            </Button>
          </div>
        </div>

        {local.length === 0 ? (
          <Empty
            icon={<UploadCloud size={20} />}
            title="队列还是空的"
            desc="导入一个 30~90 分钟的长视频试试：抽音轨只要几秒，识别时间取决于模型大小和机器性能。"
            action={
              <Button variant="primary" size="sm" onClick={pick} icon={<FolderOpen size={13} />}>
                选择文件
              </Button>
            }
          />
        ) : (
          <div>
            {local.map((t, i) => (
              <TaskCard key={t.id} task={t} index={i} />
            ))}
          </div>
        )}
      </div>

      <div className="hint" style={{ marginTop: 18 }}>
        已累计 {transcripts.length} 篇文稿 · 数据保存在本机，不会上传云端（除非你在设置里配置了远程 ASR / 大模型）
      </div>
    </div>
  )
}
