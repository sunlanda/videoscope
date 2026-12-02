import { app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

/**
 * 落盘日志。
 *
 * 之前所有错误都只走 console.log —— 从 Finder 启动的应用等于把日志丢进黑洞，
 * 白屏现场一点痕迹都不留。这里把主进程、渲染进程上报、崩溃事件统一写到
 * `~/Library/Application Support/video-analysis/logs/main-YYYY-MM-DD.log`，
 * 出问题时让用户直接把文件夹发过来就能定位。
 *
 * 设计上刻意保持「绝不抛异常」：日志本身失败不能把应用带崩。
 */

const MAX_BYTES = 4 * 1024 * 1024
const KEEP_DAYS = 7

export type LogLevel = 'INFO' | 'WARN' | 'ERROR'

let cachedDir: string | null = null
let stream: fs.WriteStream | null = null
let streamDay = ''
let written = 0

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function stamp(d = new Date()): string {
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const abs = Math.abs(off)
  return (
    `${dayKey(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.` +
    `${String(d.getMilliseconds()).padStart(3, '0')} ${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  )
}

export function logDir(): string {
  if (cachedDir) return cachedDir
  try {
    cachedDir = path.join(app.getPath('userData'), 'logs')
    fs.mkdirSync(cachedDir, { recursive: true })
  } catch {
    cachedDir = path.join(app.getPath('temp'), 'videoscope-logs')
    try {
      fs.mkdirSync(cachedDir, { recursive: true })
    } catch {}
  }
  return cachedDir
}

export function logFilePath(): string {
  return path.join(logDir(), `main-${dayKey()}.log`)
}

/** 清理超过保留期的旧日志，避免常年堆积 */
function prune(): void {
  try {
    const cutoff = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000
    for (const f of fs.readdirSync(logDir())) {
      if (!/^main-\d{4}-\d{2}-\d{2}\.log$/.test(f)) continue
      const p = path.join(logDir(), f)
      if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p)
    }
  } catch {}
}

function ensureStream(): fs.WriteStream | null {
  const day = dayKey()
  if (stream && streamDay === day && written < MAX_BYTES) return stream
  try {
    stream?.end()
  } catch {}
  stream = null
  try {
    // 单文件超限就往后编号，同一天也不无限增长
    let file = path.join(logDir(), `main-${day}.log`)
    if (fs.existsSync(file)) {
      const st = fs.statSync(file)
      if (st.size >= MAX_BYTES) file = path.join(logDir(), `main-${day}-${Date.now()}.log`)
      written = st.size >= MAX_BYTES ? 0 : st.size
    } else {
      written = 0
    }
    stream = fs.createWriteStream(file, { flags: 'a' })
    stream.on('error', () => {
      stream = null
    })
    streamDay = day
    return stream
  } catch {
    return null
  }
}

function stringify(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  if (value instanceof Error) return `${value.name}: ${value.message}`
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

export function log(level: LogLevel, scope: string, message: string, extra?: unknown): void {
  const line = `${stamp()} [${level}] [${scope}] ${message}${extra !== undefined ? ` | ${stringify(extra)}` : ''}\n`
  try {
    const s = ensureStream()
    if (s) {
      s.write(line)
      written += Buffer.byteLength(line)
    }
  } catch {}
  // 开发时控制台也能看到
  if (level === 'ERROR') console.error(line.trim())
  else console.log(line.trim())
}

export const info = (scope: string, message: string, extra?: unknown) => log('INFO', scope, message, extra)
export const warn = (scope: string, message: string, extra?: unknown) => log('WARN', scope, message, extra)
export const error = (scope: string, message: string, extra?: unknown) => log('ERROR', scope, message, extra)

/** 错误对象专用：带堆栈，且不会因为循环引用炸掉 */
export function errorOf(scope: string, message: string, err: unknown, extra?: unknown): void {
  const stack = err instanceof Error ? err.stack || err.message : stringify(err)
  log('ERROR', scope, message, { stack, extra })
}

/** 读最近 N 行，给「复制诊断信息」用 */
export function tail(lines = 300): string {
  try {
    const raw = fs.readFileSync(logFilePath(), 'utf-8')
    return raw.split('\n').slice(-lines).join('\n')
  } catch {
    return ''
  }
}

export function openLogDir(): void {
  void shell.openPath(logDir())
}

export function initLogging(): void {
  prune()
  info('app', '启动', {
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
    packaged: app.isPackaged,
    os: `${process.getSystemVersion?.() || ''}`
  })
}
