import fs from 'node:fs'
import path from 'node:path'
import type { ModelDownloadState } from '@shared/types'
import { dirs } from './storage'

export const MODELS = [
  { name: 'tiny', size: '75 MB', note: '最快，中文效果一般' },
  { name: 'base', size: '142 MB', note: '快速试听' },
  { name: 'small', size: '466 MB', note: '速度/质量平衡，日常够用' },
  { name: 'medium', size: '1.5 GB', note: '长访谈推荐' },
  { name: 'large-v3', size: '3.1 GB', note: '最高质量，慢' },
  { name: 'large-v3-turbo', size: '1.6 GB', note: '接近 large 质量，速度快（推荐）' }
] as const

const MIRRORS = [
  (n: string) => `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${n}.bin`,
  (n: string) => `https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-${n}.bin`
]

const states = new Map<string, ModelDownloadState>()
let listener: ((s: ModelDownloadState) => void) | null = null

export function onModelProgress(cb: (s: ModelDownloadState) => void): () => void {
  listener = cb
  return () => {
    if (listener === cb) listener = null
  }
}

function emit(s: ModelDownloadState): void {
  states.set(s.name, s)
  listener?.({ ...s })
}

export function listModelStates(): ModelDownloadState[] {
  const dir = dirs().models
  return MODELS.map((m) => {
    const file = path.join(dir, `ggml-${m.name}.bin`)
    const exists = fs.existsSync(file)
    const running = states.get(m.name)
    if (exists) {
      return { name: m.name, status: 'done', received: fs.statSync(file).size, total: fs.statSync(file).size }
    }
    return running || { name: m.name, status: 'idle', received: 0, total: 0 }
  })
}

export async function downloadModel(name: string): Promise<{ ok: boolean; error?: string }> {
  const dir = dirs().models
  fs.mkdirSync(dir, { recursive: true })
  const target = path.join(dir, `ggml-${name}.bin`)
  if (fs.existsSync(target)) {
    emit({ name, status: 'done', received: fs.statSync(target).size, total: fs.statSync(target).size })
    return { ok: true }
  }

  let lastErr = ''
  for (const mirror of MIRRORS) {
    try {
      emit({ name, status: 'downloading', received: 0, total: 0 })
      const res = await fetch(mirror(name), { redirect: 'follow' })
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
      const total = Number(res.headers.get('content-length') || 0)
      const tmp = `${target}.part`
      const fh = fs.createWriteStream(tmp)
      let received = 0
      let lastTick = 0
      const reader = res.body.getReader()
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          fh.write(Buffer.from(value))
          received += value.length
          const now = Date.now()
          if (now - lastTick > 400) {
            lastTick = now
            emit({ name, status: 'downloading', received, total })
          }
        }
      }
      await new Promise<void>((resolve, reject) => {
        fh.on('error', reject)
        fh.end(() => resolve())
      })
      fs.renameSync(tmp, target)
      emit({ name, status: 'done', received, total: received })
      return { ok: true }
    } catch (e: any) {
      lastErr = e?.message || String(e)
      try {
        const tmp = `${target}.part`
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
      } catch {}
    }
  }
  emit({ name, status: 'error', received: 0, total: 0, error: lastErr })
  return { ok: false, error: `模型下载失败：${lastErr}` }
}
