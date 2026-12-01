import path from 'node:path'
import fs from 'node:fs'
import { run, which, version } from './proc'
import { getSettings } from './settings'

export interface ProbeInfo {
  durationSec: number
  hasVideo: boolean
  hasAudio: boolean
  sizeBytes: number
  bitrate?: number
  format?: string
}

export function ffmpegBin(): string {
  const s = getSettings()
  return s.ffmpegPath || which('ffmpeg') || 'ffmpeg'
}

export function ffprobeBin(): string {
  const s = getSettings()
  if (s.ffprobePath) return s.ffprobePath
  const fromEnv = which('ffprobe')
  if (fromEnv) return fromEnv
  // 用户可能只给了 ffmpeg 路径，尝试同目录的 ffprobe
  if (s.ffmpegPath) {
    const guess = path.join(path.dirname(s.ffmpegPath), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe')
    if (fs.existsSync(guess)) return guess
  }
  return 'ffprobe'
}

export async function probeMedia(input: string, signal?: AbortSignal): Promise<ProbeInfo> {
  const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', input]
  const r = await run(ffprobeBin(), args, { signal, timeoutMs: 60_000 })
  if (r.code !== 0) {
    // 有些网络流 ffprobe 会超时但仍能解码，退化为"未知时长"
    if (!fs.existsSync(input) && /^https?:/i.test(input)) {
      return { durationSec: 0, hasVideo: true, hasAudio: true, sizeBytes: 0 }
    }
    throw new Error(`ffprobe 无法读取该文件：${(r.stderr || r.error || '').split('\n').slice(-2).join(' ').slice(0, 240)}`)
  }
  let info: any = {}
  try {
    info = JSON.parse(r.stdout || '{}')
  } catch {}
  const streams: any[] = info.streams || []
  const hasVideo = streams.some((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1)
  const hasAudio = streams.some((s) => s.codec_type === 'audio')
  const durationSec =
    Number(info.format?.duration) ||
    Number(streams.find((s) => s.codec_type === 'audio')?.duration) ||
    0
  const sizeBytes = Number(info.format?.size) || (fs.existsSync(input) ? fs.statSync(input).size : 0)
  return {
    durationSec: Math.round(durationSec * 10) / 10,
    hasVideo,
    hasAudio,
    sizeBytes,
    bitrate: Number(info.format?.bit_rate) || undefined,
    format: info.format?.format_name
  }
}

export interface ExtractOptions {
  input: string
  output: string
  durationSec?: number
  signal?: AbortSignal
  onProgress?: (ratio: number, text: string) => void
  headers?: Record<string, string>
  streamCopy?: boolean
}

/**
 * 统一转 16kHz 单声道 wav —— Whisper 系列模型的标准输入。
 * 视频文件先只抽音轨（-vn），30~90 分钟的访谈通常 5~10 秒内完成。
 */
export async function extractAudio(opts: ExtractOptions): Promise<string> {
  fs.mkdirSync(path.dirname(opts.output), { recursive: true })
  const args = ['-hide_banner', '-nostdin', '-y']
  if (opts.headers && Object.keys(opts.headers).length) {
    const h = Object.entries(opts.headers)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\r\n')
    args.push('-headers', `${h}\r\n`, '-user_agent', opts.headers['User-Agent'] || 'Mozilla/5.0')
  }
  args.push('-i', opts.input, '-vn', '-map', '0:a:0?', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le')
  args.push('-progress', 'pipe:1', '-nostats', '-loglevel', 'error')
  args.push(opts.output)

  const dur = opts.durationSec || 0
  let lastEmit = 0
  let loggedError = ''

  const r = await run(ffmpegBin(), args, {
    signal: opts.signal,
    onStdout: (line) => {
      const m = /^out_time_ms=(\d+)/.exec(line)
      if (m && dur > 0) {
        const ratio = Math.min(0.99, Number(m[1]) / 1_000_000 / dur)
        const now = Date.now()
        if (now - lastEmit > 220) {
          lastEmit = now
          opts.onProgress?.(ratio, `音频解码 ${(ratio * 100).toFixed(0)}%`)
        }
      }
    },
    onStderr: (line) => {
      if (line.trim()) loggedError = (loggedError + ' ' + line).slice(-400)
    }
  })

  if (opts.signal?.aborted) throw new Error('已取消')
  if (r.code !== 0 || !fs.existsSync(opts.output)) {
    throw new Error(`音频提取失败：${loggedError.trim().slice(0, 300) || r.error || '未知错误'}`)
  }
  opts.onProgress?.(1, '音频解码完成')
  return opts.output
}

export async function checkFfmpeg(): Promise<{ ok: boolean; path: string; version?: string; error?: string }> {
  const bin = ffmpegBin()
  const p = which(bin) || (path.isAbsolute(bin) && fs.existsSync(bin) ? bin : null)
  if (!p) {
    return {
      ok: false,
      path: bin,
      error: '未找到 ffmpeg。请安装（macOS: brew install ffmpeg，Windows: 下载 release 并加入 PATH），或在设置里指定绝对路径。'
    }
  }
  const v = version(p, ['-version'])
  return { ok: !!v, path: p, version: v || undefined, error: v ? undefined : 'ffmpeg 无法执行' }
}

export async function checkFfprobe(): Promise<{ ok: boolean; path: string; version?: string; error?: string }> {
  const bin = ffprobeBin()
  const p = which(bin) || (path.isAbsolute(bin) && fs.existsSync(bin) ? bin : null)
  if (!p) return { ok: false, path: bin, error: '未找到 ffprobe（通常随 ffmpeg 一起安装）' }
  const v = version(p, ['-version'])
  return { ok: !!v, path: p, version: v || undefined, error: v ? undefined : 'ffprobe 无法执行' }
}

export const AUDIO_EXT = ['.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.wma', '.amr', '.aiff']
export const VIDEO_EXT = ['.mp4', '.mov', '.mkv', '.avi', '.webm', '.flv', '.wmv', '.m4v', '.ts', '.mpeg', '.mpg', '.3gp']
export const MEDIA_EXT = [...VIDEO_EXT, ...AUDIO_EXT]
