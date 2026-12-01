import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * 从 Finder / 启动台双击打开时，GUI 进程不会读取 shell 的 profile，
 * PATH 只有 /usr/bin:/bin:/usr/sbin:/sbin，于是 brew 装的 ffmpeg、whisper-cli、
 * yt-dlp 全部"未就绪"。这里在进程启动时补齐常见安装目录。
 */
function ensurePath(): void {
  if (process.platform === 'win32') return
  const home = os.homedir()
  const extra = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/usr/local/sbin',
    '/opt/local/bin',
    path.join(home, '.local/bin'),
    path.join(home, 'bin'),
    path.join(home, '.pyenv', 'shims')
  ]
  const parts = (process.env.PATH || '').split(path.delimiter).filter(Boolean)
  const missing = extra.filter((p) => {
    try {
      return fs.existsSync(p) && !parts.includes(p)
    } catch {
      return false
    }
  })
  if (missing.length) process.env.PATH = [...missing, ...parts].join(path.delimiter)
}

ensurePath()

export interface RunOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  signal?: AbortSignal
  onStdout?: (chunk: string) => void
  onStderr?: (chunk: string) => void
  timeoutMs?: number
  input?: string
}

export interface RunResult {
  code: number
  stdout: string
  stderr: string
  error?: string
}

/** 逐行回调的分块器，避免进度解析拿到半行 */
function makeLineReader(cb?: (line: string) => void) {
  let buf = ''
  return {
    push(chunk: string): string[] {
      buf += chunk
      const lines: string[] = []
      let idx: number
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).replace(/\r$/, '')
        buf = buf.slice(idx + 1)
        lines.push(line)
        cb?.(line)
      }
      // 有些工具用 \r 刷新进度
      const cr = buf.lastIndexOf('\r')
      if (cr >= 0) {
        const line = buf.slice(0, cr)
        buf = buf.slice(cr + 1)
        if (line.trim()) {
          lines.push(line)
          cb?.(line)
        }
      }
      return lines
    },
    flush(): string {
      const rest = buf
      buf = ''
      return rest
    }
  }
}

export function run(cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    if (opts.signal?.aborted) {
      resolve({ code: -1, stdout: '', stderr: '', error: 'aborted' })
      return
    }
    let child: ChildProcessWithoutNullStreams
    try {
      child = spawn(cmd, args, {
        cwd: opts.cwd,
        env: { ...process.env, ...(opts.env || {}) },
        windowsHide: true
      }) as ChildProcessWithoutNullStreams
    } catch (e: any) {
      resolve({ code: -1, stdout: '', stderr: '', error: e?.message || String(e) })
      return
    }

    let stdout = ''
    let stderr = ''
    let settled = false
    const outLines = makeLineReader(opts.onStdout)
    const errLines = makeLineReader(opts.onStderr)

    const kill = () => {
      try {
        child.kill('SIGTERM')
        setTimeout(() => {
          try {
            if (!child.killed) child.kill('SIGKILL')
          } catch {}
        }, 1500)
      } catch {}
    }
    opts.signal?.addEventListener('abort', kill, { once: true })

    const timer = opts.timeoutMs
      ? setTimeout(() => {
          kill()
        }, opts.timeoutMs)
      : null

    const finish = (code: number, error?: string) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      opts.signal?.removeEventListener('abort', kill)
      outLines.flush()
      errLines.flush()
      resolve({ code, stdout, stderr, error })
    }

    child.stdout?.setEncoding('utf-8')
    child.stderr?.setEncoding('utf-8')
    child.stdout?.on('data', (d: string) => {
      stdout += d
      outLines.push(d)
    })
    child.stderr?.on('data', (d: string) => {
      stderr += d
      errLines.push(d)
    })
    child.on('error', (e: any) => finish(-1, e?.message || String(e)))
    child.on('close', (code) => finish(code ?? -1, opts.signal?.aborted ? 'aborted' : undefined))

    if (opts.input) {
      try {
        child.stdin?.end(opts.input)
      } catch {}
    } else {
      try {
        child.stdin?.end()
      } catch {}
    }
  })
}

export function which(cmd: string): string | null {
  if (!cmd) return null
  if (path.isAbsolute(cmd) || cmd.includes('/') || cmd.includes('\\')) {
    try {
      fs.accessSync(cmd, fs.constants.X_OK)
      return cmd
    } catch {
      return null
    }
  }

  // 直接扫 PATH，比 spawnSync('which') 更可靠：不依赖外部命令，
  // 也不会因为 GUI 进程的 PATH 缺失而漏判。
  const exts =
    process.platform === 'win32'
      ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
      : ['']
  const hasExt = exts.some((e) => cmd.toLowerCase().endsWith(e.toLowerCase()))
  const candidates = hasExt ? [''] : exts

  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue
    for (const ext of candidates) {
      const full = path.join(dir, cmd + ext)
      try {
        fs.accessSync(full, fs.constants.X_OK)
        return full
      } catch {
        /* 继续找 */
      }
    }
  }
  return null
}

export function version(cmd: string, args: string[] = ['--version'], timeout = 6000): string | null {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf-8', timeout })
    const text = `${r.stdout || ''}${r.stderr || ''}`.trim()
    return text ? text.split('\n')[0].slice(0, 120) : null
  } catch {
    return null
  }
}

export function fileSize(p: string): number {
  try {
    return fs.statSync(p).size
  } catch {
    return 0
  }
}

export function rmrf(p: string): void {
  try {
    if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true })
  } catch {}
}
