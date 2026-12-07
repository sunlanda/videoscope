import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { execFile } from 'node:child_process'
import type { DocImportItem, DocImportResult, Paragraph, Transcript } from '@shared/types'
import { parseSubtitle } from './subtitles'
import { saveTranscript } from './transcripts'
import { uid } from './storage'

/**
 * 文稿库的「文档导入」：不经过语音识别，直接把文件里的文字抽出来存成文稿。
 * 与本地解析的导入是两条完全不同的路径：
 *   本地解析 → 音视频 → 抽音轨 → ASR → 文稿
 *   文稿库导入 → 文档 → 抽文字 → 文稿（没有时间轴）
 *
 * 依赖策略：不引入原生模块。
 *   .docx 自带极简 ZIP + XML 解析；.pdf 用 pdfjs-dist（纯 JS）；
 *   .rtf / .doc 在 macOS 上交给系统 textutil，其他平台给出明确提示。
 */

export const DOC_EXTS = [
  '.txt',
  '.md',
  '.markdown',
  '.text',
  '.log',
  '.srt',
  '.vtt',
  '.html',
  '.htm',
  '.docx',
  '.doc',
  '.rtf',
  '.pdf'
]

export function isDocPath(p: string): boolean {
  return DOC_EXTS.some((e) => p.toLowerCase().endsWith(e))
}

const FORMAT_LABEL: Record<string, string> = {
  '.txt': 'TXT',
  '.md': 'Markdown',
  '.markdown': 'Markdown',
  '.text': 'TXT',
  '.log': '日志文本',
  '.srt': 'SRT 字幕',
  '.vtt': 'WebVTT 字幕',
  '.html': 'HTML',
  '.htm': 'HTML',
  '.docx': 'Word',
  '.doc': 'Word（旧版）',
  '.rtf': 'RTF',
  '.pdf': 'PDF'
}

export interface DocExtract {
  text: string
  /** TXT / Word / PDF …，用于界面展示 */
  format: string
  /** 抽取过程中的提醒，例如"扫描版 PDF 没有文字层" */
  note?: string
}

/* ----------------------------- 文本解码 ----------------------------- */

function decodeText(buf: Buffer): string {
  let body = buf
  if (body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) body = body.subarray(3)
  // UTF-16 带 BOM：Word 另存的 txt 经常是这种
  if ((body[0] === 0xff && body[1] === 0xfe) || (body[0] === 0xfe && body[1] === 0xff)) {
    try {
      return new TextDecoder('utf-16le').decode(body)
    } catch {}
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body)
  } catch {}
  // 国内 txt 大量是 GBK/GB18030，Node 自带解码器，不必引 iconv
  for (const enc of ['gb18030', 'big5']) {
    try {
      const s = new TextDecoder(enc, { fatal: true }).decode(body)
      if (s.trim()) return s
    } catch {}
  }
  return new TextDecoder('utf-8').decode(body)
}

/** 行尾统一、去掉行内多余空白、压缩空行 */
function tidy(raw: string): string {
  const normalized = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return normalized
    .split('\n')
    .map((l) => l.replace(/[ \t]{2,}/g, ' ').trimEnd())
    .join('\n')
}

/**
 * 部分 PDF 字体会把「一」映射成康熙部首 ⼀（U+2F00），
 * 只对这几个区段做 NFKC，避免把全角标点也一起改掉。
 */
function fixRadicals(s: string): string {
  return s.replace(/[\u2e80-\u2fdf]/g, (ch) => ch.normalize('NFKC'))
}

/* ----------------------------- HTML ----------------------------- */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ldquo: '“',
  rdquo: '”',
  mdash: '—',
  hellip: '…'
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (all, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      if (Number.isFinite(code) && code > 0 && code < 0x110000) return String.fromCodePoint(code)
      return all
    }
    return ENTITIES[body.toLowerCase()] ?? all
  })
}

function htmlToText(html: string): string {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|h[1-6]|li|tr|blockquote|pre)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '· ')
    .replace(/<td[^>]*>/gi, '\t')
    .replace(/<[^>]+>/g, '')
  return tidy(decodeEntities(body))
}

/* ----------------------------- DOCX ----------------------------- */

/** 极简 ZIP 读取：只认中央目录，够读 docx 里的 word/document.xml */
function unzipEntry(buf: Buffer, wanted: string): Buffer | null {
  const EOCD = 0x06054b50
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66_000); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i
      break
    }
  }
  if (eocd < 0) return null

  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  for (let i = 0; i < count && p + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null
    const method = buf.readUInt16LE(p + 10)
    const compSize = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const localOffset = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    if (name === wanted) {
      if (buf.readUInt32LE(localOffset) !== 0x04034b50) return null
      const lNameLen = buf.readUInt16LE(localOffset + 26)
      const lExtraLen = buf.readUInt16LE(localOffset + 28)
      const start = localOffset + 30 + lNameLen + lExtraLen
      const raw = buf.subarray(start, start + compSize)
      if (method === 0) return Buffer.from(raw)
      if (method === 8) {
        try {
          return zlib.inflateRawSync(raw, { finishFlush: zlib.constants.Z_SYNC_FLUSH })
        } catch {
          return null
        }
      }
      return null
    }
    p += 46 + nameLen + extraLen + commentLen
  }
  return null
}

function docxToText(file: string): string {
  const buf = fs.readFileSync(file)
  const xml = unzipEntry(buf, 'word/document.xml')
  if (!xml) throw new Error('这个 .docx 结构异常（找不到 word/document.xml），可能是加密文档')
  let s = xml.toString('utf8')
  s = s
    .replace(/<w:instrText[\s\S]*?<\/w:instrText>/g, '')
    .replace(/<w:tab[^>]*\/>/g, '\t')
    .replace(/<w:br[^>]*\/>|<w:cr[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g, (_m, t: string) => t)
    .replace(/<[^>]+>/g, '')
  return tidy(decodeEntities(s))
}

/* ----------------------------- PDF ----------------------------- */

/** pdf.js 的 Node 版本：纯 JS，识别字体 ToUnicode，中文 PDF 基本都能抽出来 */
async function pdfToText(file: string): Promise<string> {
  // @ts-ignore —— pdfjs-dist 只有 .mjs 类型声明，这里按需动态加载，不参与打包
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = new Uint8Array(fs.readFileSync(file))
  const doc = await pdfjs.getDocument({
    data,
    // 只取文字，不需要字体渲染 / 画布
    disableFontFace: true,
    useSystemFonts: false,
    isEvalSupported: false,
    verbosity: 0
  }).promise
  const parts: string[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    let line = ''
    for (const item of content.items as any[]) {
      if (typeof item.str !== 'string') continue
      line += item.str
      if (item.hasEOL) {
        parts.push(line)
        line = ''
      }
    }
    if (line) parts.push(line)
    parts.push('')
    page.cleanup?.()
  }
  await doc.destroy?.()
  return parts.join('\n')
}

/* ----------------------------- RTF / DOC ----------------------------- */

function runTextutil(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      '/usr/bin/textutil',
      ['-convert', 'txt', '-stdout', '-encoding', 'UTF-8', file],
      { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 },
      (err, stdout, stderr) => {
        if (err) reject(new Error((stderr || err.message || 'textutil 转换失败').trim().slice(0, 200)))
        else resolve(stdout)
      }
    )
  })
}

/** RTF 的非 macOS 兜底：只去掉控制字，足够拿到正文 */
function rtfToText(raw: string): string {
  let s = raw.replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex: string) => {
    const code = parseInt(hex, 16)
    return code >= 0x20 ? String.fromCharCode(code) : ''
  })
  s = s
    .replace(/\{\\\*[\s\S]*?\}/g, '')
    .replace(/\\u(-?\d+)\??/g, (_m, n: string) => String.fromCharCode(Number(n) < 0 ? Number(n) + 65536 : Number(n)))
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\line/g, '\n')
    .replace(/\\tab/g, '\t')
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '')
  return decodeEntities(s)
}

/* ----------------------------- 统一入口 ----------------------------- */

export async function extractDocument(file: string): Promise<DocExtract> {
  const ext = path.extname(file).toLowerCase()
  const format = FORMAT_LABEL[ext] || ext.replace('.', '').toUpperCase() || '文本'
  fs.accessSync(file, fs.constants.R_OK)

  if (ext === '.pdf') {
    const text = tidy(fixRadicals(await pdfToText(file)))
    if (!text) {
      throw new Error('这份 PDF 没有文字层（多为扫描件）。可以先用「本地解析」把它当视频/音频跑一遍 OCR 之外的方案，或另存为 docx/txt 再导入')
    }
    return { text, format }
  }

  if (ext === '.docx') return { text: docxToText(file), format }

  if (ext === '.doc' || ext === '.rtf') {
    if (process.platform === 'darwin') {
      const text = tidy(await runTextutil(file))
      if (!text) throw new Error('文档里没有可识别的文字')
      return { text, format }
    }
    if (ext === '.rtf') return { text: tidy(rtfToText(decodeText(fs.readFileSync(file)))), format }
    throw new Error('旧版 .doc 需要 macOS 的 textutil，其他平台请另存为 .docx / .txt 再导入')
  }

  const raw = decodeText(fs.readFileSync(file))

  if (ext === '.srt' || ext === '.vtt') {
    const segments = parseSubtitle(raw)
    if (!segments.length) throw new Error('没有解析到字幕内容，确认是 SRT / WebVTT 格式')
    const text = tidy(segments.map((s) => s.text).join('\n'))
    return { text, format, note: `已解析 ${segments.length} 条字幕，时间轴已丢弃` }
  }

  if (ext === '.html' || ext === '.htm') return { text: htmlToText(raw), format }

  return { text: tidy(raw), format }
}

/* ----------------------------- 落成文稿 ----------------------------- */

/**
 * 没有时间轴的文本按段落切：优先空行，其次按行数聚合成 3~6 行的段落，
 * 避免整篇变成一大坨。start 用 -1，界面据此不显示时间码。
 */
function toParagraphs(text: string): Paragraph[] {
  const blocks = text
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
  const out: Paragraph[] = []
  const push = (chunk: string) => {
    if (chunk.trim()) out.push({ start: -1, end: 0, text: chunk.trim() })
  }
  for (const block of blocks) {
    if (block.length <= 600) {
      push(block)
      continue
    }
    // 超长段落（比如整篇没有空行）：按句子边界切
    const sentences = block.split(/(?<=[。！？；.!?])\s*/)
    let buf = ''
    for (const s of sentences) {
      buf += s
      if (buf.length >= 420) {
        push(buf)
        buf = ''
      }
    }
    if (buf.trim()) push(buf)
  }
  if (!out.length) push(text)
  return out
}

function countWords(text: string): number {
  return (text.match(/[\u4e00-\u9fa5]/g)?.length || 0) + (text.match(/[a-zA-Z]+/g)?.length || 0)
}

/** 导入一批文档，逐篇抽取文字并入库；单篇失败不影响其他 */
export async function importDocuments(paths: string[]): Promise<DocImportResult> {
  const created: DocImportItem[] = []
  const failed: { path: string; error: string }[] = []

  for (const file of paths) {
    try {
      const doc = await extractDocument(file)
      if (!doc.text.trim()) throw new Error('没有抽到任何文字内容')
      const paragraphs = toParagraphs(doc.text)
      const title = path.basename(file, path.extname(file)).replace(/\s+/g, ' ').trim().slice(0, 160) || '未命名文档'
      const words = countWords(doc.text)

      const transcript: Transcript = {
        id: uid('tr_'),
        title,
        source: file,
        kind: 'local',
        durationSec: 0,
        engine: `文档导入 · ${doc.format}`,
        text: doc.text,
        segments: [],
        sentences: [],
        paragraphs,
        createdAt: Date.now(),
        words,
        meta: {
          importFormat: doc.format,
          importedFrom: file,
          author: '本地文档'
        }
      }
      saveTranscript(transcript)
      created.push({ id: transcript.id, title, words, format: doc.format })
    } catch (e: any) {
      failed.push({ path: file, error: e?.message || String(e) })
    }
  }

  return { ok: created.length > 0, created, failed }
}
