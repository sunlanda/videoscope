import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Braces,
  BrainCircuit,
  Check,
  FileText,
  Layers,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  UserRound
} from 'lucide-react'
import type { ChatTurn, Transcript } from '@shared/types'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import { fmtTime } from '../lib/utils'
import { Badge, Button, Empty, Field, Input, Modal, ProgressBar, Textarea, Tooltip } from '../components/ui'

const SUGGESTIONS = [
  '他对年轻人买房给过哪些具体建议？',
  '2025 年和 2026 年的观点有什么变化？',
  '他的资产配置框架可以拆成哪几步？'
]

export default function KnowledgePage() {
  const collections = useApp((s) => s.collections)
  const transcripts = useApp((s) => s.transcripts)
  const activeId = useApp((s) => s.activeCollectionId)
  const setActive = useApp((s) => s.setActiveCollection)
  const refreshCollections = useApp((s) => s.refreshCollections)
  const openViewer = useApp((s) => s.openViewer)
  const setPage = useApp((s) => s.setPage)
  const settings = useApp((s) => s.settings)
  const toast = useApp((s) => s.toast)

  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [showManage, setShowManage] = useState(false)
  const [name, setName] = useState('')
  const [persona, setPersona] = useState('')
  const [desc, setDesc] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [idx, setIdx] = useState<{ ratio: number; message: string } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const active = useMemo(() => collections.find((c) => c.id === activeId) || null, [collections, activeId])

  useEffect(() => {
    setTurns([])
    setInput('')
  }, [activeId])

  useEffect(() => {
    const off = api.collections.onProgress((p) => {
      if (p.collectionId === activeId) {
        setIdx({ ratio: p.ratio, message: p.message })
      }
    })
    return off
  }, [activeId])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [turns.length, loading])

  const create = async () => {
    if (!name.trim()) {
      toast('给 IP 集起个名字', 'error')
      return
    }
    const c = await api.collections.create(name.trim(), desc.trim(), persona.trim())
    await refreshCollections()
    setActive(c.id)
    setShowNew(false)
    setName('')
    setDesc('')
    setPersona('')
    toast('IP 集已创建，去添加文稿吧', 'ok')
    setShowManage(true)
  }

  const build = async () => {
    if (!active) return
    setIdx({ ratio: 0.01, message: '准备切块…' })
    try {
      const c = await api.collections.buildIndex(active.id)
      await refreshCollections()
      toast(`索引完成：${c.index?.chunks || 0} 块${c.index?.semantic ? ' · 语义向量' : ' · 本地向量'}`, 'ok')
    } catch (e: any) {
      toast(e?.message || '建索引失败', 'error')
    } finally {
      setTimeout(() => setIdx(null), 900)
    }
  }

  const ask = async (question?: string) => {
    const q = (question ?? input).trim()
    if (!q || !active) return
    setInput('')
    setTurns((t) => [...t, { role: 'user', content: q }])
    setLoading(true)
    try {
      const ans = await api.chat.ask({
        collectionId: active.id,
        question: q,
        history: turns.slice(-4)
      })
      setTurns((t) => [
        ...t,
        { role: 'assistant', content: ans.answer, citations: ans.citations, mode: ans.mode, model: ans.model }
      ])
      await refreshCollections()
    } catch (e: any) {
      setTurns((t) => [...t, { role: 'assistant', content: `出错了：${e?.message || e}` }])
    } finally {
      setLoading(false)
    }
  }

  const toggleItem = async (tid: string) => {
    if (!active) return
    const next = new Set(picked)
    next.has(tid) ? next.delete(tid) : next.add(tid)
    setPicked(next)
  }

  const saveItems = async () => {
    if (!active) return
    const current = new Set(active.transcriptIds)
    const toAdd = [...picked].filter((id) => !current.has(id))
    const toRemove = active.transcriptIds.filter((id) => !picked.has(id))
    for (const id of toAdd) await api.collections.addItems(active.id, [id])
    for (const id of toRemove) await api.collections.removeItem(active.id, id)
    await refreshCollections()
    setShowManage(false)
    toast('文稿已更新，索引需要重建', 'ok')
  }

  const removeCollection = async () => {
    if (!active) return
    await api.collections.remove(active.id)
    await refreshCollections()
    toast('已删除 IP 集', 'ok')
  }

  const noLlm =
    !settings.llm.apiKey && !/^https?:\/\/(127\.0\.0\.1|localhost)/i.test(settings.llm.baseUrl || '')

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>IP 知识库</h1>
          <p>把同一个人的所有文稿汇成一个集合，建向量索引后跨期合并问答，回答带原文出处与时间戳。</p>
        </div>
        <div className="head-actions">
          <Button icon={<Settings2 size={15} />} onClick={() => setPage('settings')}>
            模型设置
          </Button>
          <Button variant="primary" icon={<Plus size={15} />} onClick={() => setShowNew(true)}>
            新建 IP 集
          </Button>
        </div>
      </header>

      <div className="kb-grid">
        <div className="kb-list">
          {collections.length === 0 && (
            <div style={{ padding: 14 }}>
              <div className="hint" style={{ marginBottom: 10 }}>
                还没有 IP 集。建议按人物建：例如「付鹏」「某基金经理」。
              </div>
              <Button size="sm" variant="soft" icon={<Plus size={13} />} onClick={() => setShowNew(true)}>
                新建
              </Button>
            </div>
          )}
          {collections.map((c) => (
            <div
              key={c.id}
              className={`kb-item ${c.id === activeId ? 'active' : ''}`}
              onClick={() => setActive(c.id)}
            >
              <div className="kb-name">
                <span className="ellipsis">{c.name}</span>
                {c.index ? <Badge tone="ok">已索引</Badge> : <Badge tone="warn">未索引</Badge>}
              </div>
              <div className="kb-meta">
                {c.transcriptIds.length} 篇文稿 · {c.index ? `${c.index.chunks} 块` : '待建索引'}
              </div>
            </div>
          ))}
        </div>

        <div className="chat-panel">
          {!active ? (
            <div className="kb-empty">
              <div>
                <div className="empty-icon" style={{ margin: '0 auto 10px' }}>
                  <BrainCircuit size={20} />
                </div>
                <div className="empty-title">先建一个 IP 集</div>
                <p className="hint" style={{ maxWidth: 320 }}>
                  把同一人物的多期文稿放进来，就能问「他这些年对 X 的看法怎么变」。回答会附上出处，方便你回看原片。
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="chat-head">
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span style={{ fontSize: 14, fontWeight: 700 }} className="ellipsis">
                      {active.name}
                    </span>
                    {active.index ? (
                      <Badge tone="accent">
                        <Braces size={10} /> {active.index.chunks} 块 · {active.index.semantic ? '语义' : '本地'}
                      </Badge>
                    ) : (
                      <Badge tone="warn">未建索引</Badge>
                    )}
                  </div>
                  <div className="hint ellipsis" style={{ marginTop: 2 }}>
                    {active.persona || active.description || '暂无对象描述'}
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Layers size={13} />}
                    onClick={() => {
                      setPicked(new Set(active.transcriptIds))
                      setShowManage(true)
                    }}
                  >
                    文稿 {active.transcriptIds.length}
                  </Button>
                  <Button size="sm" icon={<RefreshCw size={13} />} onClick={build} disabled={!!idx}>
                    重建索引
                  </Button>
                  <Tooltip content="删除该 IP 集">
                    <button className="btn btn-ghost btn-icon" onClick={removeCollection} aria-label="删除">
                      <Trash2 size={14} />
                    </button>
                  </Tooltip>
                </div>
              </div>

              {idx && (
                <div style={{ marginBottom: 10 }}>
                  <div className="task-status-line">
                    <span>{idx.message}</span>
                    <span className="pct">{Math.round(idx.ratio * 100)}%</span>
                  </div>
                  <ProgressBar value={idx.ratio} />
                </div>
              )}

              <div className="chat-scroll" ref={scrollRef}>
                {turns.length === 0 && (
                  <div style={{ padding: '8px 2px' }}>
                    <div className="row" style={{ gap: 8, marginBottom: 10 }}>
                      <Sparkles size={15} style={{ color: 'var(--accent)' }} />
                      <span style={{ fontWeight: 650, fontSize: 13.5 }}>跨期合并问答</span>
                    </div>
                    <div className="hint" style={{ maxWidth: 560, lineHeight: 1.9, marginBottom: 14 }}>
                      所有回答只依据该 IP 集内的文稿，跨年份的观点会自动按时间线对比。回答不长，但每条都给出处。
                    </div>
                    {noLlm && (
                      <div
                        className="card card-pad"
                        style={{ marginBottom: 14, background: 'var(--warn-soft)', borderColor: 'var(--warn)' }}
                      >
                        <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>未配置问答模型</div>
                        <div className="hint">
                          现在会返回「原文摘录」兜底。配置 OpenAI 兼容接口或本地 Ollama 后，可得到归纳式回答。
                        </div>
                        <Button size="sm" className="mt10" onClick={() => setPage('settings')} icon={<Settings2 size={12} />}>
                          去配置
                        </Button>
                      </div>
                    )}
                    <div className="suggest">
                      {SUGGESTIONS.map((s) => (
                        <button key={s} onClick={() => void ask(s)}>
                          {s}
                        </button>
                      ))}
                    </div>

                    <div className="guide-grid">
                      <div className="guide-item">
                        <div className="guide-step">STEP 01</div>
                        <div className="guide-title">汇入文稿</div>
                        <div className="guide-desc">把同一人物的多期访谈 / 演讲加进这个集合</div>
                      </div>
                      <div className="guide-item">
                        <div className="guide-step">STEP 02</div>
                        <div className="guide-title">建立索引</div>
                        <div className="guide-desc">按语义切块并写入向量，30 分钟视频约 2 秒</div>
                      </div>
                      <div className="guide-item">
                        <div className="guide-step">STEP 03</div>
                        <div className="guide-title">跨期提问</div>
                        <div className="guide-desc">观点按年份对齐，答案逐条标注原文出处</div>
                      </div>
                    </div>
                  </div>
                )}

                {turns.map((t, i) => (
                  <motion.div
                    key={i}
                    className={`msg ${t.role}`}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.24 }}
                  >
                    <div className="msg-avatar">
                      {t.role === 'user' ? <UserRound size={14} /> : <BrainCircuit size={14} />}
                    </div>
                    <div style={{ minWidth: 0, maxWidth: '82%' }}>
                      <div className="msg-bubble">{t.content}</div>
                      {!!t.citations?.length && (
                        <div className="cites">
                          {t.citations.map((c) => (
                            <div
                              className="cite"
                              key={c.n}
                              onClick={() => void openViewer(c.transcriptId)}
                              style={{ cursor: 'pointer' }}
                            >
                              <span className="cite-n">{c.n}</span>
                              <div style={{ minWidth: 0 }}>
                                <div className="ellipsis" style={{ fontWeight: 600, color: 'var(--text-2)' }}>
                                  {c.title}
                                </div>
                                <div className="ellipsis" style={{ color: 'var(--text-3)' }}>
                                  {fmtTime(c.start)} – {fmtTime(c.end)} · 相关度 {(c.score * 100).toFixed(0)}%
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      {t.role === 'assistant' && t.mode && (
                        <div className="hint row" style={{ gap: 6, marginTop: 6 }}>
                          <Badge tone={t.mode === 'llm' ? 'accent' : 'warn'}>
                            {t.mode === 'llm' ? t.model || '模型' : '原文摘录'}
                          </Badge>
                        </div>
                      )}
                    </div>
                  </motion.div>
                ))}

                <AnimatePresence>
                  {loading && (
                    <motion.div
                      className="msg"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      <div className="msg-avatar">
                        <BrainCircuit size={14} />
                      </div>
                      <div className="msg-bubble">
                        <span className="typing">
                          <i />
                          <i />
                          <i />
                        </span>
                        <span className="hint" style={{ marginLeft: 8 }}>
                          检索 {active.index?.chunks || 0} 个片段并合并观点…
                        </span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="chat-input-bar">
                <Textarea
                  className="chat-input"
                  value={input}
                  placeholder={`向「${active.name}」的文稿提问，Enter 发送，Shift+Enter 换行`}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void ask()
                    }
                  }}
                />
                <Button
                  variant="primary"
                  icon={<Send size={14} />}
                  loading={loading}
                  onClick={() => void ask()}
                  disabled={!input.trim() || loading}
                  style={{ height: 44 }}
                >
                  提问
                </Button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 新建 IP 集 */}
      <Modal
        open={showNew}
        onOpenChange={setShowNew}
        title="新建 IP 集"
        desc="一个 IP 集 = 一个人物的全部文稿 + 一套索引"
        footer={
          <>
            <Button size="sm" onClick={() => setShowNew(false)}>
              取消
            </Button>
            <Button size="sm" variant="primary" onClick={create} icon={<Check size={13} />}>
              创建
            </Button>
          </>
        }
      >
        <div className="col" style={{ gap: 14 }}>
          <Field label="名称" hint="例如：付鹏 · 宏观与资产配置">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="给这个 IP 集起个名字" />
          </Field>
          <Field label="对象描述（可选）" hint="写清身份与关注领域，会作为问答时的背景提示，显著提升回答准确度">
            <Input
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              placeholder="例如：宏观经济学家，长期跟踪居民资产负债表、房地产与利率"
            />
          </Field>
          <Field label="备注（可选）">
            <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="记录一下这个集合的用途" />
          </Field>
        </div>
      </Modal>

      {/* 管理文稿 */}
      <Modal
        open={showManage}
        onOpenChange={setShowManage}
        title="选择纳入该 IP 集的文稿"
        desc="勾选后会参与检索；新增或移除都会让索引失效，记得重建。"
        footer={
          <>
            <Button size="sm" onClick={() => setShowManage(false)}>
              取消
            </Button>
            <Button size="sm" variant="primary" onClick={saveItems} icon={<Check size={13} />}>
              保存（{picked.size}）
            </Button>
          </>
        }
      >
        {transcripts.length === 0 ? (
          <Empty icon={<FileText size={18} />} title="文稿库是空的" desc="先去解析几个视频，再回来加入 IP 集。" />
        ) : (
          <div style={{ maxHeight: 420, overflowY: 'auto' }}>
            {transcripts.map((t: Transcript) => {
              const on = picked.has(t.id)
              return (
                <button
                  key={t.id}
                  className="list-item"
                  style={{ width: '100%', textAlign: 'left', borderColor: on ? 'var(--accent-soft-2)' : undefined }}
                  onClick={() => void toggleItem(t.id)}
                >
                  <span
                    style={{
                      width: 17,
                      height: 17,
                      borderRadius: 5,
                      border: `1.5px solid ${on ? 'var(--accent)' : 'var(--border-strong)'}`,
                      background: on ? 'var(--accent)' : 'transparent',
                      display: 'grid',
                      placeItems: 'center',
                      flex: 'none'
                    }}
                  >
                    {on && <Check size={11} color="var(--accent-fg)" />}
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="ellipsis" style={{ fontSize: 13, fontWeight: 550 }}>
                      {t.title}
                    </div>
                    <div className="hint">
                      {fmtTime(t.durationSec)} · {t.words} 字 · {t.meta?.author || '未知'}
                    </div>
                  </div>
                  {on && <Badge tone="accent">已选</Badge>}
                </button>
              )
            })}
          </div>
        )}
      </Modal>
    </div>
  )
}
