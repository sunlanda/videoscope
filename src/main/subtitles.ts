import type { Segment } from '@shared/types'

/** 解析 WebVTT / SRT 字幕为统一片段。平台自带字幕质量往往优于 ASR，优先复用。 */

function toSeconds(t: string): number {
  const m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/.exec(t.trim())
  if (!m) return 0
  const [, h, mm, ss, ms] = m
  return Number(h || 0) * 3600 + Number(mm) * 60 + Number(ss) + Number(ms.padEnd(3, '0')) / 1000
}

function stripTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\{\\[^}]+\}/g, '')
    .trim()
}

export function parseSubtitle(raw: string): Segment[] {
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const blocks = text.split(/\n{2,}/)
  const segs: Segment[] = []

  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim())
    if (!lines.length) continue
    if (/^WEBVTT/.test(lines[0])) continue
    const timeIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeIdx < 0) continue
    const [a, b] = lines[timeIdx].split('-->')
    const start = toSeconds(a)
    const end = toSeconds(((b || '').trim().split(/\s+/)[0] || ''))
    const content = lines
      .slice(timeIdx + 1)
      .map(stripTags)
      .filter(Boolean)
      .join(' ')
    if (!content) continue
    // 去掉纯音乐/纯符号行
    if (!/[\u4e00-\u9fa5a-zA-Z0-9]/.test(content)) continue
    const prev = segs[segs.length - 1]
    if (prev && Math.abs(prev.start - start) < 0.05 && prev.text === content) continue
    segs.push({ start, end: end > start ? end : start + 2, text: content })
  }
  // 平台自动字幕常带重叠滚动（滚动字幕），做一次去重合并
  const merged: Segment[] = []
  for (const s of segs) {
    const prev = merged[merged.length - 1]
    if (prev && s.text === prev.text) continue
    if (prev && s.text.startsWith(prev.text) && s.text.length - prev.text.length < 12) {
      prev.text = s.text
      prev.end = s.end
      continue
    }
    merged.push({ ...s })
  }
  return merged
}
