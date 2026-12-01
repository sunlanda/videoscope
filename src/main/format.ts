import type { Paragraph, Segment } from '@shared/types'

/**
 * 文稿排版：把 ASR 的 token / 碎片段变成人能读的文字。
 *
 * 时间戳来自 whisper.cpp 的 token 级 offsets（段级时间戳首尾相接，没有停顿信息）。
 * 规则按实测的中文语速校准：
 *   正常字间/词间 50~120ms，短语间 ~300ms，句间 400~600ms，换话题 1s+
 *
 *   gap >= 1.1s  → 段落
 *   gap >= 0.50s → 句号
 *   gap >= 0.30s → 逗号
 *   否则直接相连
 *
 * 另外：模型自己输出的标点优先保留；整句没有标点时，才在"然后 / 所以 / 但是…"
 * 这类话语标记前补逗号，并按疑问语气补问号。
 */

const PARA_GAP = 1.1
const SENT_GAP = 0.5
const COMMA_GAP = 0.3
/** 同一口气内的 token，间隔小于这个值就拼起来 */
const MERGE_GAP = 0.12
const MAX_SENT_CHARS = 56
const MAX_PARA_CHARS = 380
const MAX_PARA_SENTS = 5

/** 话语标记：前面补逗号，让长句有呼吸感 */
const MARKERS = [
  '然后',
  '所以',
  '但是',
  '不过',
  '因为',
  '其实',
  '另外',
  '而且',
  '如果',
  '虽然',
  '当然',
  '首先',
  '其次',
  '最后',
  '同时',
  '结果',
  '否则',
  '于是',
  '就是说',
  '也就是说',
  '换句话说',
  '对吧',
  '是吧',
  '问题是',
  '重点是'
]

const PUNCT = /[，。！？；：、,.!?;:]$/
const TERMINAL = /[。！？.!?]$/
const CJK = /[\u4e00-\u9fa5]/

function isLatin(ch: string): boolean {
  return /[A-Za-z0-9]/.test(ch)
}

/** 中文直接相接，中英之间留一个空格 */
function join(a: string, b: string): string {
  if (!a) return b
  if (!b) return a
  const tail = a.slice(-1)
  const head = b.charAt(0)
  if ((isLatin(tail) && CJK.test(head)) || (CJK.test(tail) && isLatin(head))) return `${a} ${b}`
  if (isLatin(tail) && isLatin(head)) return `${a} ${b}`
  return `${a}${b}`
}

/** 去掉句首的语气词与重复口头禅，但不动正文 */
function trimFillers(text: string): string {
  return text
    .replace(/^[嗯呃啊哦唉诶]{1,3}[，,、]?/, '')
    .replace(/^(那个|这个)[，,、]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isQuestion(text: string): boolean {
  const t = text.replace(/[。，、；：\s]+$/, '')
  if (/(吗|呢|吧|对不对|是不是|好不好|行不行|有没有|能不能|可不可以)$/.test(t)) return true
  if (/^(为什么|怎么|什么|哪儿|哪里|哪个|谁|多少|多久|是不是|有没有|能不能|要不要)/.test(t)) return true
  // "…，你说对吧？" 这类反问
  if (/(难道|岂不)/.test(t)) return true
  return false
}

/** 在长句的话语标记前补逗号 */
function addInnerCommas(text: string): string {
  let out = ''
  let sincePunct = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    // 判断当前位置是否是一个话语标记的开头
    if (sincePunct >= 9 && !PUNCT.test(out.slice(-1))) {
      const rest = text.slice(i, i + 6)
      const marker = MARKERS.find((m) => rest.startsWith(m))
      // "就是" 太常见，只在句中（不是句首）且前面是实词时补
      if (marker && out.length > 0) {
        out += '，'
        sincePunct = 0
      }
    }
    out += ch
    if (PUNCT.test(ch)) sincePunct = 0
    else sincePunct++
  }
  return out
}

/** 断句友好的字：中文没有空格，硬断时优先切在这些字后面 */
const BREAK_AFTER = new Set('的了是就也都而但在和与把被给对从到说讲这那吧呢啊嘛过们时后前里'.split(''))

function naturalCut(window: string): number {
  for (let i = window.length - 1; i >= 12; i--) {
    if (BREAK_AFTER.has(window[i])) return i
  }
  return -1
}

/** 超长句在最近的逗号处断开，避免一整屏没有停顿 */
function splitLongSentence(text: string): string[] {
  if (text.length <= MAX_SENT_CHARS) return [text]
  const parts: string[] = []
  let rest = text
  while (rest.length > MAX_SENT_CHARS) {
    const window = rest.slice(0, MAX_SENT_CHARS)
    let cut = Math.max(window.lastIndexOf('，'), window.lastIndexOf('、'), window.lastIndexOf('；'), window.lastIndexOf(','))
    // 找不到标点就往外多找一点，再不行就在虚词后断，最后才硬断
    if (cut < 12) {
      const wide = rest.slice(0, MAX_SENT_CHARS + 16)
      const w = Math.max(wide.lastIndexOf('，'), wide.lastIndexOf('、'), wide.lastIndexOf('；'), wide.lastIndexOf(','))
      if (w >= 12) cut = w
      else {
        const n = naturalCut(window)
        cut = n >= 12 ? n : MAX_SENT_CHARS - 1
      }
    }
    parts.push(rest.slice(0, cut + 1))
    rest = rest.slice(cut + 1)
  }
  if (rest) parts.push(rest)
  return parts
}

/** 模型给的是半角标点，中文语境下统一成全角，读起来才像中文 */
function fixPunct(text: string): string {
  return text
    .replace(/([\u4e00-\u9fa5])\.(?!\d)/g, '$1。')
    .replace(/([\u4e00-\u9fa5])\?/g, '$1？')
    .replace(/([\u4e00-\u9fa5])!/g, '$1！')
    .replace(/,([\u4e00-\u9fa5])/g, '，$1')
    .replace(/([\u4e00-\u9fa5]),/g, '$1，')
    .replace(/;([\u4e00-\u9fa5])/g, '；$1')
    .replace(/([\u4e00-\u9fa5]);/g, '$1；')
    .replace(/:([\u4e00-\u9fa5])/g, '：$1')
}

export interface FormattedTranscript {
  sentences: Segment[]
  paragraphs: Paragraph[]
  text: string
}

/**
 * @param raw 原始片段（可能非常碎）
 */
export function formatTranscript(raw: Segment[]): FormattedTranscript {
  // 1) 把同一口气内的 token 拼成短语（不跨越 120ms 以上的停顿）
  const units: Segment[] = []
  for (const s of raw) {
    const text = (s.text || '').trim()
    if (!text) continue
    const start = Math.max(0, Number(s.start) || 0)
    const end = Math.max(start + 0.02, Number(s.end) || start + 0.2)
    const prev = units[units.length - 1]
    if (prev && start - prev.end < MERGE_GAP && (prev.text + text).length < 32) {
      prev.text = join(prev.text, text)
      prev.end = Math.max(prev.end, end)
      continue
    }
    units.push({ start, end, text })
  }

  // 2) 按停顿组装句子
  const sentences: Segment[] = []
  let buf = ''
  let sentStart = 0
  let sentEnd = 0
  let lastEnd = 0
  const SOFT_END = /[，,、；;：:]$/
  const ANY_PUNCT = /[，。！？；：、,.!?;:]/

  const flushSentence = (endAt?: number) => {
    let body = buf.trim()
    buf = ''
    if (!body) return
    // 句末标点先摘下来，拆完长句再安回去
    let terminal = ''
    if (TERMINAL.test(body)) {
      terminal = body.slice(-1)
      body = body.slice(0, -1)
    }
    body = body.replace(/[，,、；;：:]+$/, '')
    if (!body) return
    if (!ANY_PUNCT.test(body) && body.length > 24) body = addInnerCommas(body)

    const chunks = splitLongSentence(body)
    // 一句被拆成多段时，按字数比例把时间摊开，否则每段都标同一个时间
    const totalChars = chunks.reduce((a, c) => a + c.length, 0) || 1
    const t0 = sentStart
    const span = Math.max(0.1, (endAt ?? sentEnd) - sentStart)
    let acc = 0
    for (let i = 0; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1
      let piece = chunks[i].replace(/^[，,、；;：:]+/, '')
      const share = (chunks[i].length / totalChars) * span
      const start = t0 + acc
      acc += share
      const end = isLast ? Math.max(start + 0.1, endAt ?? sentEnd) : start + share
      if (!isLast) {
        piece = piece.replace(/[，,、；;：:]+$/, '')
        sentences.push({ start, end, text: fixPunct(`${piece}，`) })
        continue
      }
      piece = piece.replace(/[，,、；;：:]+$/, '')
      if (!piece) continue
      const tail = terminal || (isQuestion(piece) ? '？' : '。')
      sentences.push({ start, end, text: fixPunct(`${piece}${tail}`) })
    }
  }

  for (const u of units) {
    const gap = u.start - lastEnd
    if (!buf) {
      sentStart = u.start
      sentEnd = u.end
      buf = trimFillers(u.text)
      lastEnd = u.end
      continue
    }

    // 模型已经给了句末标点，直接收句
    if (TERMINAL.test(buf)) {
      flushSentence(lastEnd)
      sentStart = u.start
      sentEnd = u.end
      buf = trimFillers(u.text)
      lastEnd = u.end
      continue
    }

    const soft = SOFT_END.test(buf)
    // 距上一个标点太短时，不凭间隙插标点 —— VAD 会在词与词之间制造 300~500ms 的伪停顿，
    // 不加这层保护就会出现"先，租后买，先，小后大"这种断法。
    const tail = buf.replace(/^.*[，。！？；：、,.!?;:]/, '').trim()
    // 以逗号结尾时，短停顿（<0.9s）视为同一句的继续，避免把一句话拆碎
    if (gap >= SENT_GAP && tail.length >= 4 && !(soft && gap < 0.9)) {
      flushSentence(lastEnd)
      sentStart = u.start
      sentEnd = u.end
      buf = trimFillers(u.text)
    } else if (gap >= COMMA_GAP && !soft && tail.length >= 8) {
      buf = `${buf}，${trimFillers(u.text)}`
      sentEnd = u.end
    } else {
      buf = join(buf, trimFillers(u.text))
      sentEnd = u.end
    }
    lastEnd = u.end
  }
  flushSentence(lastEnd)

  // 3) 句子 → 段落
  const paragraphs: Paragraph[] = []
  let pStart = 0
  let pEnd = 0
  let pText = ''
  let pCount = 0
  const flushPara = () => {
    if (!pText.trim()) return
    paragraphs.push({ start: pStart, end: pEnd, text: pText.trim() })
    pText = ''
    pCount = 0
  }
  for (const s of sentences) {
    const gap = pText ? s.start - pEnd : 0
    if (pText && (gap >= PARA_GAP || pCount >= MAX_PARA_SENTS || pText.length + s.text.length > MAX_PARA_CHARS)) {
      flushPara()
    }
    if (!pText) {
      pStart = s.start
      pText = s.text
    } else {
      pText = join(pText, s.text)
    }
    pEnd = s.end
    pCount++
  }
  flushPara()

  return { sentences, paragraphs, text: paragraphs.map((p) => p.text).join('\n\n') }
}
