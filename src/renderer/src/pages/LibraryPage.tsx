import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  Clock,
  FileText,
  Library,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  UploadCloud
} from 'lucide-react'
import type { Transcript } from '@shared/types'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import { fmtDuration, fmtRelative } from '../lib/utils'
import { Badge, Button, Empty, Input, Modal, Segmented, Select } from '../components/ui'

type SortKey = 'recent' | 'long' | 'words'

function formatOf(t: Transcript): string | undefined {
  if (t.meta?.importFormat) return t.meta.importFormat
  if (/^文档导入/.test(t.engine || '')) return (t.engine || '').split('·').pop()?.trim()
  return undefined
}

export default function LibraryPage() {
  const transcripts = useApp((s) => s.transcripts)
  const collections = useApp((s) => s.collections)
  const refreshLibrary = useApp((s) => s.refreshLibrary)
  const refreshCollections = useApp((s) => s.refreshCollections)
  const openViewer = useApp((s) => s.openViewer)
  const setPage = useApp((s) => s.setPage)
  const toast = useApp((s) => s.toast)

  const [q, setQ] = useState('')
  const [sort, setSort] = useState<SortKey>('recent')
  const [pendingDelete, setPendingDelete] = useState<Transcript | null>(null)
  const [target, setTarget] = useState('')
  const [importing, setImporting] = useState(false)
  const [drag, setDrag] = useState(false)

  /**
   * 文稿库的导入走「文档抽文字」这条路（txt / md / docx / pdf …），
   * 和本地解析的「音视频转写」是两件事，所以不跳页面、就地完成。
   */
  const importDocs = async (paths: string[]) => {
    if (!paths.length) return
    setImporting(true)
    try {
      const r = await api.docs.import(paths)
      await refreshLibrary()
      if (r.created.length) {
        const words = r.created.reduce((a, c) => a + c.words, 0)
        toast(`已导入 ${r.created.length} 篇文档 · ${words} 字`, 'ok')
      }
      if (r.failed.length) {
        const first = r.failed[0]
        toast(
          `${r.failed.length} 个文件没能导入：${first.path.split('/').pop()} —— ${first.error}`,
          'error'
        )
      }
    } catch (e: any) {
      toast(e?.message || '导入失败', 'error')
    } finally {
      setImporting(false)
    }
  }

  const pickDocs = async () => {
    const paths = await api.dialog.pickDocs()
    await importDocs(paths)
  }

  const list = useMemo(() => {
    const kw = q.trim().toLowerCase()
    const filtered = transcripts.filter(
      (t) => !kw || t.title.toLowerCase().includes(kw) || t.text.toLowerCase().includes(kw)
    )
    const sorted = [...filtered]
    if (sort === 'long') sorted.sort((a, b) => b.durationSec - a.durationSec)
    else if (sort === 'words') sorted.sort((a, b) => b.words - a.words)
    else sorted.sort((a, b) => b.createdAt - a.createdAt)
    return sorted
  }, [transcripts, q, sort])

  const totalWords = transcripts.reduce((a, t) => a + t.words, 0)
  const totalHours = transcripts.reduce((a, t) => a + t.durationSec, 0) / 3600

  const doExport = async (t: Transcript) => {
    const r = await api.transcripts.export(t.id, 'md')
    if (r.ok && r.path) {
      toast(`已导出到 ${r.path}`, 'ok')
      void api.shell.showItemInFolder(r.path)
    } else toast(r.error || '导出失败', 'error')
  }

  const doAdd = async (cid: string, t: Transcript) => {
    if (!cid) return
    await api.collections.addItems(cid, [t.id])
    await refreshCollections()
    const c = collections.find((x) => x.id === cid)
    toast(`《${t.title.slice(0, 12)}…》已加入《${c?.name || ''}》`, 'ok')
    setTarget('')
  }

  return (
    <div
      className="page"
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={(e) => {
        // 只有真正离开页面才收起遮罩（子元素之间移动也会触发 dragleave）
        if (e.currentTarget === e.target) setDrag(false)
      }}
      onDrop={async (e) => {
        if (!e.dataTransfer?.files?.length) return
        e.preventDefault()
        setDrag(false)
        const paths = Array.from(e.dataTransfer.files)
          .map((f) => api.dialog.pathForFile(f))
          .filter(Boolean)
        await importDocs(paths)
      }}
    >
      {drag && (
        <div className="drop-mask">
          <div className="drop-mask-inner">
            <UploadCloud size={26} />
            <div>松手导入到文稿库</div>
            <span className="hint">支持 txt / md / srt / docx / pdf / html</span>
          </div>
        </div>
      )}

      <header className="page-head">
        <div>
          <h1>文稿库</h1>
          <p>
            共 {transcripts.length} 篇 · {Math.round(totalWords / 1000)}k 字 · 约{' '}
            {totalHours.toFixed(1)} 小时内容。全文检索、导出、加入 IP 集都在这里。
          </p>
        </div>
        <div className="head-actions">
          <Button icon={<UploadCloud size={15} />} loading={importing} onClick={pickDocs}>
            导入文档
          </Button>
          <Button variant="primary" icon={<Plus size={15} />} onClick={() => setPage('kb')}>
            新建 IP 集
          </Button>
        </div>
      </header>

      <div className="row" style={{ gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 240 }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)' }}
          />
          <Input
            placeholder="搜索标题或全文…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ paddingLeft: 33 }}
          />
        </div>
        <Segmented<SortKey>
          value={sort}
          onChange={setSort}
          options={[
            { value: 'recent', label: '最近' },
            { value: 'long', label: '时长' },
            { value: 'words', label: '字数' }
          ]}
        />
        <Button icon={<SlidersHorizontal size={14} />} onClick={() => void refreshLibrary()}>
          刷新
        </Button>
      </div>

      {list.length === 0 ? (
        <Empty
          icon={<Library size={20} />}
          title={q ? '没有匹配的文稿' : '文稿库还是空的'}
          desc={
            q
              ? '换个关键词试试，检索会同时匹配标题和正文。'
              : '解析一个视频会自动生成文稿；已有的 txt / md / Word / PDF 也可以直接导入，抽文字后同样能检索、问答、导出。'
          }
          action={
            !q && (
              <Button variant="primary" size="sm" onClick={pickDocs} icon={<UploadCloud size={13} />}>
                导入文档
              </Button>
            )
          }
        />
      ) : (
        <div>
          {list.map((t, i) => (
            <motion.div
              key={t.id}
              className="list-item"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i * 0.02, 0.16), duration: 0.24 }}
              onClick={() => void openViewer(t.id)}
              style={{ alignItems: 'flex-start', padding: '14px 16px' }}
            >
              <div className="avatar" style={{ marginTop: 2 }}>
                {t.kind === 'online' ? (t.site || 'ON').slice(0, 2) : <FileText size={16} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <div style={{ fontSize: 14, fontWeight: 650, minWidth: 0 }} className="ellipsis">
                    {t.title}
                  </div>
                  {t.engine && <Badge tone="accent">{t.engine}</Badge>}
                  {t.meta?.fromSubtitle && <Badge tone="ok">平台字幕</Badge>}
                </div>
                <div className="hint row" style={{ gap: 6, margin: '3px 0 6px', flexWrap: 'wrap' }}>
                  <span>{formatOf(t) ? `文档 · ${formatOf(t)}` : t.meta?.author || '未知作者'}</span>
                  <span>·</span>
                  <span className="row" style={{ gap: 3 }}>
                    <Clock size={10} /> {t.durationSec ? fmtDuration(t.durationSec) : '无时间轴'}
                  </span>
                  <span>·</span>
                  <span>{t.words} 字</span>
                  <span>·</span>
                  <span>{fmtRelative(t.createdAt)}</span>
                </div>
                <div className="dim ellipsis-2" style={{ fontSize: 12.5, lineHeight: 1.7 }}>
                  {t.text.replace(/\n+/g, ' ').slice(0, 180)}
                </div>
              </div>

              <div className="col" style={{ gap: 6, alignItems: 'flex-end' }} onClick={(e) => e.stopPropagation()}>
                <div className="row" style={{ gap: 6 }}>
                  <Button size="sm" variant="soft" onClick={() => void openViewer(t.id)}>
                    查看
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void doExport(t)}>
                    导出
                  </Button>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {collections.length > 0 && (
                    <Select
                      value={target}
                      onChange={(v) => void doAdd(v, t)}
                      placeholder="加入 IP 集"
                      width={128}
                      options={collections.map((c) => ({ value: c.id, label: c.name }))}
                    />
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setPendingDelete(t)}
                    icon={<Trash2 size={13} />}
                    aria-label="删除"
                  />
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      <Modal
        open={!!pendingDelete}
        onOpenChange={(v) => !v && setPendingDelete(null)}
        title="删除这篇文稿？"
        desc="文稿文件会从本机删除，已构建的 IP 集索引需要重新生成。"
        size="sm"
        footer={
          <>
            <Button size="sm" onClick={() => setPendingDelete(null)}>
              取消
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={async () => {
                if (!pendingDelete) return
                await api.transcripts.remove(pendingDelete.id)
                await refreshLibrary()
                setPendingDelete(null)
                toast('已删除', 'ok')
              }}
            >
              删除
            </Button>
          </>
        }
      >
        <div className="dim" style={{ fontSize: 13 }}>
          {pendingDelete?.title}
        </div>
      </Modal>
    </div>
  )
}
