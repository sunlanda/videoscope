import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { StorageEntry, StorageReport } from '@shared/types'

/**
 * 极简 JSON 持久化层：
 * 桌面工具的数据量（几百小时文稿 + 万级向量块）用 JSON + 原子写完全够，
 * 换来的是零原生依赖、跨平台打包无坑。后续要上 SQLite 只需替换本文件。
 */

let cachedRoot: string | null = null

export function appRoot(): string {
  return app.getPath('userData')
}

export function setDataRoot(dir: string): void {
  cachedRoot = dir
}

export function dataRoot(): string {
  if (cachedRoot) return cachedRoot
  const s = readJson<any>(settingsFile(), null)
  cachedRoot = s?.dataDir && fs.existsSync(s.dataDir) ? s.dataDir : path.join(appRoot(), 'data')
  return cachedRoot
}

export function dirs(): {
  root: string
  transcripts: string
  collections: string
  cache: string
  models: string
  bin: string
  exports: string
} {
  const root = dataRoot()
  const d = {
    root,
    transcripts: path.join(root, 'transcripts'),
    collections: path.join(root, 'collections'),
    cache: path.join(appRoot(), 'cache'),
    models: path.join(root, 'models'),
    bin: path.join(appRoot(), 'bin'),
    exports: path.join(root, 'exports')
  }
  for (const v of Object.values(d)) fs.mkdirSync(v, { recursive: true })
  return d
}

export function settingsFile(): string {
  return path.join(appRoot(), 'settings.json')
}

export function readJson<T>(file: string, fallback: T): T {
  try {
    if (!fs.existsSync(file)) return fallback
    const raw = fs.readFileSync(file, 'utf-8')
    if (!raw.trim()) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf-8')
  fs.renameSync(tmp, file)
}

export class JsonStore<T> {
  constructor(
    private file: () => string,
    private fallback: T
  ) {}

  read(): T {
    return readJson<T>(this.file(), this.fallback)
  }

  write(value: T): void {
    writeJson(this.file(), value)
  }
}

export function uid(prefix = ''): string {
  return `${prefix}${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`
}

export function safeFileName(name: string, max = 80): string {
  return (
    name
      .replace(/[\\/:*?"<>|\n\r\t]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max) || 'untitled'
  )
}

export function humanSize(bytes: number): string {
  if (!bytes) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(u.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / Math.pow(1024, i)).toFixed(i ? 1 : 0)} ${u[i]}`
}

/* ----------------------------- 存储体检 ----------------------------- */

function dirSize(target: string): { bytes: number; files: number } {
  try {
    const st = fs.statSync(target)
    if (st.isFile()) return { bytes: st.size, files: 1 }
  } catch {
    return { bytes: 0, files: 0 }
  }
  let bytes = 0
  let files = 0
  const walk = (d: string) => {
    let list: fs.Dirent[]
    try {
      list = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of list) {
      const p = path.join(d, e.name)
      if (e.isSymbolicLink()) continue
      if (e.isDirectory()) walk(p)
      else {
        try {
          const st = fs.statSync(p)
          bytes += st.size
          files++
        } catch {}
      }
    }
  }
  walk(target)
  return { bytes, files }
}

function entry(
  key: string,
  label: string,
  p: string,
  kind: 'core' | 'optional' | 'temp',
  desc: string
): StorageEntry {
  const { bytes, files } = dirSize(p)
  return { key, label, path: p, bytes, files, kind, desc }
}

/** 数据目录体检：哪些是核心、哪些能删、三方依赖大概占多少 */
export function storageStats(): StorageReport {
  const d = dirs()
  const root = d.root
  const entries = [
    entry('models', 'Whisper 模型', d.models, 'core', '识别必需，至少留 1 个。large-v3-turbo 约 1.6 GB，small 约 466 MB'),
    entry('transcripts', '文稿', d.transcripts, 'core', '你的转写结果，纯 JSON，通常每篇几十 KB'),
    entry('collections', 'IP 集与索引', d.collections, 'core', '集合定义与向量索引，删了要重建'),
    entry('tasks', '任务记录', path.join(root, 'tasks.json'), 'core', '队列状态与运行日志'),
    entry('exports', '导出文件', d.exports, 'optional', '导出的 md / srt / txt，可随时删'),
    entry('cacheTasks', '临时音频', path.join(d.cache, 'tasks'), 'temp', '转写用的 wav 与分段音频，任务结束会自动清理；异常退出会残留'),
    entry('cacheThumbs', '队列封面', path.join(d.cache, 'thumbs'), 'temp', '视频封面缩略图，删掉会重新生成'),
    entry('bin', '自动下载的工具', d.bin, 'optional', 'yt-dlp 等，删掉下次用到会重新下载')
  ]
  const totalBytes =
    entries.reduce((a, e) => a + e.bytes, 0) +
    (fs.existsSync(path.join(d.cache, 'fw_transcribe.py')) ? 2048 : 0)

  return {
    dataRoot: root,
    appRoot: appRoot(),
    totalBytes,
    entries,
    deps: [
      {
        name: 'ffmpeg / ffprobe',
        required: true,
        sizeLabel: '约 80–200 MB',
        note: '抽音轨、切段、取首帧。brew 版体积含依赖，静态版约 70 MB'
      },
      {
        name: 'whisper.cpp（whisper-cli + ggml 动态库）',
        required: true,
        sizeLabel: '约 6–30 MB',
        note: '本地识别引擎，不占大空间'
      },
      {
        name: 'Whisper 模型（ggml-*.bin）',
        required: true,
        sizeLabel: '75 MB – 3.1 GB',
        note: 'tiny 75 MB / base 142 MB / small 466 MB / turbo 1.6 GB / large-v3 3.1 GB，至少要有一个'
      },
      {
        name: 'VAD 模型（silero）',
        required: false,
        sizeLabel: '864 KB',
        note: '跳过静音提速，首次识别自动下载'
      },
      {
        name: 'yt-dlp',
        required: false,
        sizeLabel: '约 3 MB（单文件）',
        note: '在线视频解析；不用在线功能可以不装'
      },
      {
        name: 'Python + faster-whisper',
        required: false,
        sizeLabel: '约 1.2–2.5 GB',
        note: '备选引擎，含 ctranslate2；只用 whisper.cpp 可以不装'
      },
      {
        name: 'Ollama + bge-m3',
        required: false,
        sizeLabel: '约 1.2 GB 起',
        note: '语义向量；不装则用内置哈希向量，问答仍可用'
      }
    ]
  }
}

/** 清空临时缓存，返回释放字节数 */
export function cleanCache(): { ok: boolean; freed: number } {
  const d = dirs()
  const targets = [path.join(d.cache, 'tasks'), path.join(d.cache, 'thumbs')]
  let freed = 0
  for (const t of targets) {
    if (!fs.existsSync(t)) continue
    freed += dirSize(t).bytes
    try {
      fs.rmSync(t, { recursive: true, force: true })
    } catch {}
    fs.mkdirSync(t, { recursive: true })
  }
  return { ok: true, freed }
}
