import fs from 'node:fs'
import path from 'node:path'
import type { MediaTask, Segment, Transcript } from '@shared/types'
import { dirs, readJson, safeFileName, uid, writeJson } from './storage'
import { getSettings } from './settings'
import { formatTranscript } from './format'

function file(id: string): string {
  return path.join(dirs().transcripts, `${id}.json`)
}

export function listTranscripts(): Transcript[] {
  const dir = dirs().transcripts
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson<Transcript | null>(path.join(dir, f), null))
    .filter(Boolean)
    .map((t) => ({ ...(t as Transcript), segments: (t as Transcript).segments || [] }))
    .sort((a, b) => b.createdAt - a.createdAt)
}

export function getTranscript(id: string): Transcript | null {
  const t = readJson<Transcript | null>(file(id), null)
  if (!t) return null
  // 老版本文稿没有段落/句子结构，读的时候补齐并落盘（只做一次）
  if (!t.paragraphs?.length && t.segments?.length) {
    const f = formatTranscript(t.segments)
    t.sentences = f.sentences
    t.paragraphs = f.paragraphs
    t.text = f.text || t.text
    try {
      writeJson(file(t.id), t)
    } catch {}
  }
  return t
}

export function saveTranscript(t: Transcript): Transcript {
  writeJson(file(t.id), t)
  return t
}

export function removeTranscript(id: string): void {
  try {
    if (fs.existsSync(file(id))) fs.unlinkSync(file(id))
  } catch {}
}

/** 把逐句时间轴拼成可读文稿：按停顿分段 + 补标点（规则见 format.ts） */
export function composeParagraphs(segments: Segment[]): string {
  return formatTranscript(segments).text
}

export interface BuildTranscriptInput {
  title: string
  source: string
  kind: 'local' | 'online'
  site?: string
  segments: Segment[]
  durationSec: number
  engine?: string
  language?: string
  meta?: Transcript['meta']
  poster?: string
}

export function buildTranscript(input: BuildTranscriptInput): Transcript {
  const segments = input.segments.filter((s) => s.text.trim())
  const formatted = formatTranscript(segments)
  const text = formatted.text
  const durationSec =
    input.durationSec || (segments.length ? Math.ceil(segments[segments.length - 1].end) : 0)
  const words = (text.match(/[\u4e00-\u9fa5]/g)?.length || 0) + (text.match(/[a-zA-Z]+/g)?.length || 0)
  const t: Transcript = {
    id: uid('tr_'),
    title: (input.title || '未命名文稿').replace(/\s+/g, ' ').trim().slice(0, 160),
    source: input.source,
    kind: input.kind,
    site: input.site,
    durationSec,
    language: input.language,
    engine: input.engine,
    text,
    segments,
    sentences: formatted.sentences,
    paragraphs: formatted.paragraphs,
    createdAt: Date.now(),
    words,
    meta: input.meta,
    poster: input.poster
  }
  return saveTranscript(t)
}

export function transcriptFromTask(task: MediaTask, segments: Segment[], engine?: string, language?: string): Transcript {
  return buildTranscript({
    title: task.title,
    source: task.source,
    kind: task.kind,
    site: task.site,
    segments,
    durationSec: task.durationSec || 0,
    engine,
    language,
    meta: task.meta,
    poster: task.poster
  })
}

/* ------------------------------- 导出 ------------------------------- */

function ts(sec: number, comma = false): string {
  const s = Math.max(0, sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = Math.floor(s % 60)
  const ms = Math.round((s - Math.floor(s)) * 1000)
  const base = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
  return comma ? `${base},${String(ms).padStart(3, '0')}` : base
}

export function toMarkdown(t: Transcript): string {
  const head = [
    `# ${t.title}`,
    '',
    `> 来源：${t.site ? t.site + ' · ' : ''}${t.meta?.author || '未知作者'}  `,
    `> 原始链接/文件：${t.source}  `,
    `> 时长：${ts(t.durationSec)} · 字数：${t.words} · 引擎：${t.engine || '平台字幕'}`,
    `> 生成时间：${new Date(t.createdAt).toLocaleString('zh-CN')}`,
    '',
    '---',
    ''
  ].join('\n')

  // 按段落输出，每段带时间戳，方便对照原视频；文档导入的段落没有时间轴（start < 0）就不打时间码
  const blocks = (t.paragraphs?.length ? t.paragraphs : []).map((p) =>
    p.start >= 0 ? `**[${ts(p.start)}]** ${p.text}` : p.text
  )
  if (!blocks.length) {
    // 老文稿没有段落结构时退回逐句拼接
    const segs = t.sentences?.length ? t.sentences : t.segments
    let cursor = 0
    let acc: string[] = []
    for (const s of segs) {
      if (acc.length === 0) cursor = s.start
      acc.push(s.text)
      if (s.end - cursor > 60) {
        blocks.push(`**[${ts(cursor)}]** ${acc.join('')}`)
        acc = []
      }
    }
    if (acc.length) blocks.push(`**[${ts(cursor)}]** ${acc.join('')}`)
  }
  return `${head}${blocks.join('\n\n')}\n`
}

export function toSrt(t: Transcript): string {
  // 用合并后的句子导出，比原始碎片更适合做字幕
  const list = t.sentences?.length ? t.sentences : t.segments
  return list
    .map((s, i) => `${i + 1}\n${ts(s.start, true)} --> ${ts(s.end, true)}\n${s.text}\n`)
    .join('\n')
}

export function exportTranscript(id: string, format: 'md' | 'txt' | 'srt'): { ok: boolean; path?: string; error?: string } {
  const t = getTranscript(id)
  if (!t) return { ok: false, error: '文稿不存在' }
  if (format === 'srt') {
    const list = t.sentences?.length ? t.sentences : t.segments
    if (!list.length) return { ok: false, error: '这篇文稿没有时间轴（文档导入），无法导出字幕' }
  }
  const s = getSettings()
  const dir = s.outputDir || dirs().exports
  fs.mkdirSync(dir, { recursive: true })
  const name = `${safeFileName(t.title, 60)}.${format}`
  const out = path.join(dir, name)
  const content = format === 'md' ? toMarkdown(t) : format === 'srt' ? toSrt(t) : `${t.title}\n\n${t.text}\n`
  fs.writeFileSync(out, content, 'utf-8')
  return { ok: true, path: out }
}

/* --------------------------- 向量化切块 --------------------------- */

export interface Chunk {
  id: string
  transcriptId: string
  title: string
  start: number
  end: number
  text: string
}

/**
 * 按字幕片段边界聚合切块（不切断句子），带重叠，便于跨块检索。
 * 默认 320 字 / 80 字重叠 —— 中文口语 320 字约 90 秒，刚好是一个完整论点。
 */
export function chunkTranscript(t: Transcript, size = 320, overlap = 80): Chunk[] {
  const chunks: Chunk[] = []
  let segs = t.segments.filter((s) => s.text.trim())
  if (!segs.length) {
    // 文档导入的文稿没有逐句时间轴：按段落切成伪片段，再走同一套聚合逻辑，
    // 否则一篇几万字的文档会被塞进一个块里，检索和向量都会被截断。
    const paras = t.paragraphs?.length ? t.paragraphs : [{ start: 0, end: 0, text: t.text }]
    const pseudo: Segment[] = []
    for (const p of paras) {
      let rest = p.text.trim()
      while (rest.length > size) {
        let cut = Math.max(rest.lastIndexOf('。', size), rest.lastIndexOf('. ', size), rest.lastIndexOf('\n', size))
        if (cut < size * 0.5) cut = size
        else cut += 1
        pseudo.push({ start: 0, end: 0, text: rest.slice(0, cut).trim() })
        rest = rest.slice(cut).trim()
      }
      if (rest) pseudo.push({ start: 0, end: 0, text: rest })
    }
    segs = pseudo.filter((s) => s.text)
  }
  if (!segs.length) {
    if (t.text.trim()) {
      chunks.push({
        id: `${t.id}_0`,
        transcriptId: t.id,
        title: t.title,
        start: 0,
        end: t.durationSec,
        text: t.text.trim()
      })
    }
    return chunks
  }

  let buf: Segment[] = []
  let len = 0
  const emit = (list: Segment[]) => {
    if (!list.length) return
    chunks.push({
      id: `${t.id}_${chunks.length}`,
      transcriptId: t.id,
      title: t.title,
      start: list[0].start,
      end: list[list.length - 1].end,
      text: list.map((s) => s.text).join('')
    })
  }

  for (const s of segs) {
    buf.push(s)
    len += s.text.length
    if (len >= size) {
      emit(buf)
      // 回退末尾若干片段作为下一块的开头（至少丢掉首片段，避免重复整块）
      const tail: Segment[] = []
      let kept = 0
      for (let i = buf.length - 1; i >= 1; i--) {
        if (kept >= overlap) break
        tail.unshift(buf[i])
        kept += buf[i].text.length
      }
      buf = tail
      len = kept
    }
  }
  const rest = buf.map((s) => s.text).join('')
  if (rest.length > 40) emit(buf)
  return chunks
}
