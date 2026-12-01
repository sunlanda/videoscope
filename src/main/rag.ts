import fs from 'node:fs'
import path from 'node:path'
import type { AskInput, ChatAnswer, Citation, Collection, IndexMeta, Transcript } from '@shared/types'
import { dirs } from './storage'
import { getSettings } from './settings'
import { getCollection, updateCollection } from './collections'
import { chunkTranscript, getTranscript, type Chunk } from './transcripts'
import { chat, embedBatch, llmReady } from './llm'

/* ----------------------------- 文本预处理 ----------------------------- */

const STOP = new Set(
  '的 了 是 我 你 他 她 它 这 那 就 也 都 在 有 和 跟 与 不 说 个 们 啊 呢 吧 吗 着 把 被 对 上 下 里 中 会 要 能 很 更 还 又 就 而 及 或 一个 我们 你们 他们 这个 那个 什么 怎么 为什么'.split(' ')
)

export function tokenize(text: string): string[] {
  const t = text
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]+/g, ' ')
  const out: string[] = []
  for (const part of t.split(' ')) {
    if (!part) continue
    if (/[\u4e00-\u9fa5]/.test(part)) {
      const chars = [...part]
      for (let i = 0; i < chars.length; i++) {
        if (!STOP.has(chars[i])) out.push(chars[i])
        if (i + 1 < chars.length) {
          const bi = chars[i] + chars[i + 1]
          if (!STOP.has(bi)) out.push(bi)
        }
        if (i + 2 < chars.length) out.push(chars.slice(i, i + 3).join(''))
      }
    } else {
      out.push(part)
    }
  }
  return out
}

function fnv1a(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export const HASH_DIM = 512

/**
 * 零依赖本地"向量"：哈希 n-gram 词袋 + L2 归一化。
 * 对中文口语检索效果意外地可用，且无需下载模型、无需 GPU、毫秒级建索引。
 * 配置了 Ollama / OpenAI embedding 后会额外写入语义向量，两路融合召回。
 */
export function hashEmbed(text: string, dim = HASH_DIM): number[] {
  const v = new Float64Array(dim)
  const toks = tokenize(text)
  for (const tok of toks) {
    const h = fnv1a(tok)
    const idx = h % dim
    const sign = (h >>> 15) & 1 ? 1 : -1
    const w = tok.length >= 3 ? 1.3 : tok.length === 2 ? 1 : 0.45
    v[idx] += w * sign
  }
  let norm = 0
  for (let i = 0; i < dim; i++) norm += v[i] * v[i]
  norm = Math.sqrt(norm) || 1
  const out: number[] = new Array(dim)
  for (let i = 0; i < dim; i++) out[i] = Math.round((v[i] / norm) * 10000) / 10000
  return out
}

function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length)
  let s = 0
  for (let i = 0; i < n; i++) s += a[i] * b[i]
  return s
}

/* ------------------------------- 索引 ------------------------------- */

interface IndexedChunk extends Chunk {
  hv: number[]
  sv?: number[]
}

interface IndexFile {
  version: 1
  provider: string
  dim: number
  semantic: boolean
  builtAt: number
  chunks: IndexedChunk[]
}

function indexPath(collectionId: string): string {
  return path.join(dirs().collections, `${collectionId}.index.json`)
}

export function readIndex(collectionId: string): IndexFile | null {
  try {
    const f = indexPath(collectionId)
    if (!fs.existsSync(f)) return null
    const raw = fs.readFileSync(f, 'utf-8')
    const idx = JSON.parse(raw) as IndexFile
    if (!idx?.chunks?.length) return null
    return idx
  } catch {
    return null
  }
}

export interface BuildProgress {
  (ratio: number, message: string): void
}

const ollamaCache: { at: number; ok: boolean } = { at: 0, ok: false }

async function semanticAvailable(): Promise<boolean> {
  const s = getSettings().rag
  if (s.embedProvider === 'hash') return false
  if (s.embedProvider === 'openai') return true
  if (s.embedProvider === 'ollama') {
    if (Date.now() - ollamaCache.at < 30_000) return ollamaCache.ok
    try {
      const base = (s.embedBase || '').replace(/\/v1\/?$/, '')
      const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(1500) })
      ollamaCache.ok = res.ok
    } catch {
      ollamaCache.ok = false
    }
    ollamaCache.at = Date.now()
    return ollamaCache.ok
  }
  // auto：有 key 或本地服务可达才用语义向量
  if (s.embedKey) return true
  try {
    const base = (s.embedBase || '').replace(/\/v1\/?$/, '')
    const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(1200) })
    return res.ok
  } catch {
    return false
  }
}

export async function buildIndex(collectionId: string, onProgress?: BuildProgress): Promise<Collection> {
  const c = getCollection(collectionId)
  if (!c) throw new Error('IP 集不存在')
  const s = getSettings().rag
  const transcripts: Transcript[] = c.transcriptIds
    .map((id) => getTranscript(id))
    .filter((t): t is Transcript => !!t)
  if (!transcripts.length) throw new Error('该 IP 集还没有文稿，请先添加')

  onProgress?.(0.02, `切分 ${transcripts.length} 篇文稿…`)
  const chunks: Chunk[] = []
  for (const t of transcripts) {
    chunks.push(...chunkTranscript(t, s.chunkSize || 320, s.chunkOverlap || 80))
  }
  if (!chunks.length) throw new Error('文稿内容为空，无法建索引')

  const useSemantic = await semanticAvailable()
  let sv: number[][] | null = null
  let provider = 'hash'
  if (useSemantic) {
    onProgress?.(0.1, `生成语义向量（${chunks.length} 块）…`)
    try {
      const r = await embedBatch(
        chunks.map((c2) => c2.text),
        undefined
      )
      if (r.vectors.length === chunks.length) {
        sv = r.vectors
        provider = s.embedProvider === 'ollama' || !s.embedKey ? 'ollama' : 'openai'
      }
    } catch (e: any) {
      onProgress?.(0.12, `语义向量不可用，降级为本地哈希向量（${e?.message || e}）`)
    }
  }

  const indexed: IndexedChunk[] = chunks.map((ch, i) => {
    const item: IndexedChunk = { ...ch, hv: hashEmbed(ch.text) }
    if (sv && sv[i]) {
      const v = sv[i]
      let norm = 0
      for (const x of v) norm += x * x
      norm = Math.sqrt(norm) || 1
      item.sv = v.map((x) => Math.round((x / norm) * 10000) / 10000)
    }
    if (i % 40 === 0 && sv) onProgress?.(0.2 + (i / chunks.length) * 0.75, `写入向量 ${i}/${chunks.length}`)
    return item
  })

  const index: IndexFile = {
    version: 1,
    provider: sv ? provider : 'hash',
    dim: sv?.[0]?.length || HASH_DIM,
    semantic: !!sv,
    builtAt: Date.now(),
    chunks: indexed
  }
  onProgress?.(0.97, '写入索引文件…')
  const f = indexPath(collectionId)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const tmp = `${f}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(index), 'utf-8')
  fs.renameSync(tmp, f)

  const meta: IndexMeta = {
    builtAt: index.builtAt,
    chunks: indexed.length,
    dim: index.dim,
    provider: index.provider,
    semantic: index.semantic
  }
  const updated = updateCollection(collectionId, { index: meta })
  onProgress?.(1, `索引完成：${indexed.length} 块${index.semantic ? ' · 语义+关键词混合' : ' · 本地关键词向量'}`)
  return updated || c
}

export function collectionStats(collectionId: string): { chunks: number; tokens: number; semantic: boolean } {
  const idx = readIndex(collectionId)
  if (!idx) return { chunks: 0, tokens: 0, semantic: false }
  const tokens = idx.chunks.reduce((a, c) => a + Math.round(c.text.length / 1.6), 0)
  return { chunks: idx.chunks.length, tokens, semantic: idx.semantic }
}

/* ------------------------------ 检索 ------------------------------ */

function normalizeScores(arr: number[]): number[] {
  if (!arr.length) return arr
  let max = 0
  for (const v of arr) if (v > max) max = v
  if (max <= 0) return arr.map(() => 0)
  return arr.map((v) => Math.max(0, v) / max)
}

/** BM25（中文按 bigram/trigram 切分），IDF 能压掉"现金 vs 现金流"这类噪声 */
export function bm25Scores(queryToks: string[], texts: string[]): number[] {
  const N = texts.length
  const k1 = 1.5
  const b = 0.75
  const docs = texts.map((text) => {
    const toks = tokenize(text)
    const tf = new Map<string, number>()
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1)
    return { tf, dl: toks.length }
  })
  const avgdl = docs.reduce((a, d) => a + d.dl, 0) / Math.max(1, N)
  const q = [...new Set(queryToks)]
  const df = new Map<string, number>()
  for (const term of q) {
    let n = 0
    for (const d of docs) if (d.tf.has(term)) n++
    df.set(term, n)
  }
  return docs.map((d) => {
    let score = 0
    for (const term of q) {
      const f = d.tf.get(term) || 0
      if (!f) continue
      const n = df.get(term) || 0
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5))
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.dl) / (avgdl || 1))))
    }
    return score
  })
}

export interface Retrieved {
  chunk: IndexedChunk
  score: number
  semantic: number
  lexical: number
}

export async function retrieve(collectionId: string, question: string, k?: number): Promise<Retrieved[]> {
  const idx = readIndex(collectionId)
  if (!idx) return []
  const s = getSettings().rag
  const topK = k || s.topK || 8
  const chunks = idx.chunks

  const qh = hashEmbed(question)
  const hashScores = chunks.map((c) => cosine(qh, c.hv))
  const lexScores = bm25Scores(tokenize(question), chunks.map((c) => c.text))

  let semScores: number[] | null = null
  if (idx.semantic) {
    try {
      const r = await embedBatch([question])
      if (r.vectors[0]) semScores = chunks.map((c) => (c.sv ? cosine(r.vectors[0], c.sv) : 0))
    } catch {
      semScores = null
    }
  }

  const nh = normalizeScores(hashScores)
  const nl = normalizeScores(lexScores)
  const ns = semScores ? normalizeScores(semScores) : null

  const scored = chunks.map((c, i) => {
    const semantic = ns ? ns[i] : 0
    // 语义向量可信时以它为主；否则以 IDF 加权的 BM25 为主，哈希向量只做平滑
    const lexical = nl[i] * 0.85 + nh[i] * 0.15
    const total = ns ? semantic * 0.55 + nl[i] * 0.4 + nh[i] * 0.05 : lexical
    return { chunk: c, score: total, semantic, lexical }
  })

  scored.sort((a, b) => b.score - a.score)
  const picked = scored.slice(0, Math.max(3, topK))

  // 邻块扩展：论点常跨块，取高分块前后各一块补全语境
  const extra: Retrieved[] = []
  const seen = new Set(picked.map((p) => p.chunk.id))
  const byId = new Map(chunks.map((c, i) => [c.id, i]))
  for (const p of picked.slice(0, 3)) {
    const i = byId.get(p.chunk.id)
    if (i === undefined) continue
    for (const j of [i - 1, i + 1]) {
      const c = chunks[j]
      if (!c || seen.has(c.id) || c.transcriptId !== p.chunk.transcriptId) continue
      seen.add(c.id)
      extra.push({ chunk: c, score: p.score * 0.85, semantic: p.semantic, lexical: p.lexical })
    }
  }
  return [...picked, ...extra].sort((a, b) => b.score - a.score)
}

function mmss(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function citeTitle(t: Transcript | null, fallback: string): string {
  if (!t) return fallback
  const year = t.meta?.publishedAt ? new Date(t.meta.publishedAt).getFullYear() : new Date(t.createdAt).getFullYear()
  return `${t.title}${/20\d{2}/.test(t.title) ? '' : `（${year}）`}`
}

/* ------------------------------ 问答 ------------------------------ */

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？?!；;])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8)
}

/** 没配置大模型时的兜底：抽取式回答，直接给原文最相关的几句 + 出处 */
function extractiveAnswer(question: string, hits: Retrieved[]): string {
  const q = new Set(tokenize(question))
  const cands: { text: string; score: number; n: number }[] = []
  hits.slice(0, 6).forEach((h, i) => {
    for (const s of splitSentences(h.chunk.text)) {
      let overlap = 0
      for (const t of tokenize(s)) if (q.has(t)) overlap += 1
      cands.push({ text: s, score: overlap / Math.sqrt(s.length + 1), n: i + 1 })
    }
  })
  cands.sort((a, b) => b.score - a.score)
  const top = cands.slice(0, 5)
  if (!top.length) return '没有在已有文稿中找到相关内容。'
  return `未配置问答模型，先给出原文中最相关的片段（配置模型后可获得归纳式回答）：\n\n${top
    .map((t) => `- ${t.text} [${t.n}]`)
    .join('\n')}`
}

export async function ask(input: AskInput): Promise<ChatAnswer> {
  const started = Date.now()
  const c = getCollection(input.collectionId)
  if (!c) throw new Error('IP 集不存在')
  const question = input.question.trim()
  if (!question) throw new Error('问题不能为空')

  let idx = readIndex(c.id)
  if (!idx || !c.index) {
    await buildIndex(c.id)
    idx = readIndex(c.id)
  }
  if (!idx) throw new Error('索引构建失败')

  const hits = await retrieve(c.id, question, getSettings().rag.topK)
  if (!hits.length) throw new Error('没有召回任何内容')

  const citations: Citation[] = hits.slice(0, 8).map((h, i) => {
    const t = getTranscript(h.chunk.transcriptId)
    return {
      n: i + 1,
      transcriptId: h.chunk.transcriptId,
      title: citeTitle(t, h.chunk.title),
      start: h.chunk.start,
      end: h.chunk.end,
      text: h.chunk.text.slice(0, 600),
      score: Math.round(h.score * 1000) / 1000
    }
  })

  const ready = llmReady()
  if (!ready.ok) {
    return {
      answer: extractiveAnswer(question, hits),
      citations,
      mode: 'extractive',
      tookMs: Date.now() - started,
      retrieved: hits.length
    }
  }

  const context = citations
    .map((c2) => `[${c2.n}] 《${c2.title}》 时间 ${mmss(c2.start)}-${mmss(c2.end)}\n${c2.text}`)
    .join('\n\n')

  const system = [
    '你是一名严谨的研究助理，帮用户从某个 IP（人物/账号）的历史音视频文稿中提炼答案。',
    '硬性规则：',
    '1. 只能依据【资料】作答，资料没写的一律不补，不要用常识扩写；资料不足就直说缺什么。',
    '2. 如果问题跨越多期内容，按时间顺序合并观点：先给一句结论，再分条列时间线差异（例如 2025 年怎么说、2026 年怎么变）。',
    '3. 回答必须短而准：150~300 字，最多 5 条，每条结尾用 [编号] 标注出处。',
    '4. 引用编号只能来自【资料】，不许自造；不同期观点冲突时直接指出冲突。',
    '5. 使用简体中文，不要复述问题，不要寒暄。'
  ].join('\n')

  const user = [
    c.persona ? `【对象】${c.persona}` : '',
    `【资料】\n${context}`,
    `【问题】${question}`,
    '请按规则作答。'
  ]
    .filter(Boolean)
    .join('\n\n')

  const history = (input.history || []).slice(-4).map((h) => ({ role: h.role, content: h.content }))

  try {
    const res = await chat([
      { role: 'system', content: system },
      ...history,
      { role: 'user', content: user }
    ])
    return {
      answer: res.content,
      citations,
      mode: 'llm',
      model: res.model,
      tookMs: Date.now() - started,
      retrieved: hits.length
    }
  } catch (e: any) {
    return {
      answer: `${extractiveAnswer(question, hits)}\n\n（模型调用失败：${e?.message || e}）`,
      citations,
      mode: 'extractive',
      tookMs: Date.now() - started,
      retrieved: hits.length
    }
  }
}
