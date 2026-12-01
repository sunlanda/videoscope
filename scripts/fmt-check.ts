import fs from 'node:fs'
import { formatTranscript } from '../src/main/format'

function tokensOf(file: string) {
  const d = JSON.parse(fs.readFileSync(file, 'utf-8'))
  const out: { start: number; end: number; text: string }[] = []
  for (const seg of d.transcription || []) {
    for (const t of seg.tokens || []) {
      const text = String(t.text || '')
      if (!text || /^\[_/.test(text)) continue
      const a = Number(t.offsets?.from ?? 0) / 1000
      const b = Number(t.offsets?.to ?? 0) / 1000
      if (!a && !b) continue
      out.push({ start: a, end: Math.max(a + 0.04, b), text })
    }
  }
  return out
}

for (const [label, file] of [
  ['真实停顿音频（含 1.2s / 0.5s 静音）', '/tmp/real-tok.json'],
  ['连续播报（无停顿）', '/tmp/fmt-tok.json']
] as [string, string][]) {
  const f = formatTranscript(tokensOf(file))
  console.log(`\n===== ${label} · ${f.paragraphs.length} 段 / ${f.sentences.length} 句 =====`)
  for (const p of f.paragraphs) console.log(`[${p.start.toFixed(1)}s] ${p.text}`)
  console.log('--- 逐句 ---')
  for (const s of f.sentences) console.log(`${s.start.toFixed(1)}s ${s.text}`)
}
