import fs from 'node:fs'
import path from 'node:path'
import { ffmpegBin } from './media'
import { run } from './proc'
import { dirs, safeFileName } from './storage'
import { fetchThumbnail, fetchVideoFrame } from './online'
import { imageMimeOfFile, isBlankImage, isUsableImage } from './image'

/** 队列卡片的封面：平台封面 → 视频首帧 → 占位（前端渲染） */

export function thumbDir(): string {
  const dir = path.join(dirs().cache, 'thumbs')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function posterPath(id: string): string {
  return path.join(thumbDir(), `${safeFileName(id, 40)}.jpg`)
}

/** 统一压到 480 宽，队列里只要小图，别为封面吃磁盘 */
async function shrink(input: string, output: string, signal?: AbortSignal): Promise<boolean> {
  if (!isUsableImage(input, 0)) return false
  const r = await run(
    ffmpegBin(),
    ['-hide_banner', '-nostdin', '-y', '-i', input, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', output],
    { signal, timeoutMs: 60_000 }
  )
  return r.code === 0 && isUsableImage(output, 0)
}

/** 抽第一帧；纯音频会失败，返回 false。片头黑屏时往后多试两个点 */
export async function firstFrame(input: string, output: string, durationSec = 0, signal?: AbortSignal): Promise<boolean> {
  const points = durationSec > 6 ? [Math.min(3, durationSec * 0.1), durationSec * 0.25, durationSec * 0.5] : [0]
  for (const at of points) {
    const r = await run(
      ffmpegBin(),
      [
        '-hide_banner',
        '-nostdin',
        '-y',
        '-ss',
        String(at),
        '-i',
        input,
        '-frames:v',
        '1',
        '-vf',
        'scale=480:-2',
        '-q:v',
        '4',
        output
      ],
      { signal, timeoutMs: 90_000 }
    )
    // 纯色首帧也是真实视频帧，不能当"空白封面"丢掉（空白检测只针对平台占位图）
    if (r.code === 0 && isUsableImage(output, 0)) return true
  }
  return false
}

export interface PosterInput {
  taskId: string
  kind: 'local' | 'online'
  source: string
  durationSec?: number
  /** 平台封面地址 */
  thumbUrl?: string
  /** 下载/切分工作目录 */
  workdir?: string
  signal?: AbortSignal
  onLog?: (line: string) => void
}

/**
 * 生成海报（幂等，已有就复用）。整个流程失败不抛错 —— 封面只是锦上添花，
 * 不能因为它把转写任务搞挂。
 */
export async function makePoster(input: PosterInput): Promise<string | null> {
  const out = posterPath(input.taskId)

  // 坏文件（错误页、半截图）不能一直被当成"已有封面"复用
  if (isUsableImage(out, 256)) return out
  try {
    fs.unlinkSync(out)
  } catch {}

  // 1) 线上：平台封面
  if (input.kind === 'online') {
    // 关键：用独立目录，不能放在任务 workdir —— 任务结束会把它整个删掉，
    // 封面下载稍慢一点就会被"偶尔没有封面"。
    const thumbWork = path.join(thumbDir(), safeFileName(input.taskId, 40))
    try {
      const raw = await fetchThumbnail(input.source, thumbWork, input.thumbUrl, {
        signal: input.signal,
        log: input.onLog
      })
      if (raw && isUsableImage(raw, 0)) {
        // 平台给 webp/avif/png 都统一转 jpg；转不动就原样复制，靠文件头识别 MIME
        if (!(await shrink(raw, out, input.signal))) {
          fs.copyFileSync(raw, out)
        }
        if (isUsableImage(out, 0) && !(await isBlankImage(out, input.signal))) {
          input.onLog?.('封面已抓取')
          return out
        }
      }

      // 2) 平台没有可用封面（透明占位 / 403 / 无封面）：从最低画质视频流抽一帧
      const frame = await fetchVideoFrame(input.source, thumbWork, {
        signal: input.signal,
        log: input.onLog
      })
      if (frame && isUsableImage(frame, 0)) {
        if (!(await shrink(frame, out, input.signal))) fs.copyFileSync(frame, out)
        if (isUsableImage(out, 0)) {
          input.onLog?.('封面取自视频首帧')
          return out
        }
      }
    } catch {
      /* 忽略，继续首帧 */
    } finally {
      try {
        fs.rmSync(thumbWork, { recursive: true, force: true })
      } catch {}
    }
  }

  // 3) 本地视频首帧（线上音频没有视频轨，会自然失败）
  const candidates = [input.source]
  if (input.workdir) {
    try {
      for (const f of fs.readdirSync(input.workdir)) {
        if (/^audio\.(mp4|mkv|webm|flv|mov|ts)$/i.test(f)) candidates.push(path.join(input.workdir, f))
      }
    } catch {}
  }
  for (const src of candidates) {
    if (!src || /^https?:/i.test(src)) continue
    try {
      if (await firstFrame(src, out, input.durationSec, input.signal)) {
        input.onLog?.('封面取自视频首帧')
        return out
      }
    } catch {}
  }
  return null
}

const dataCache = new Map<string, { at: number; data: string }>()

/** 以 data URL 返回封面，MIME 由文件头决定，不能写死 jpeg */
export function posterDataUrl(id: string): string | null {
  const hit = dataCache.get(id)
  if (hit && Date.now() - hit.at < 30_000) return hit.data
  const p = posterPath(id)
  let data: string | null = null
  try {
    const mime = imageMimeOfFile(p)
    const size = fs.statSync(p).size
    if (mime && size > 0 && size < 2 * 1024 * 1024) {
      data = `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`
    }
  } catch {}
  // 只缓存成功结果：封面常常比文稿晚几秒落盘，缓存 null 会让卡片一直空着
  if (data) dataCache.set(id, { at: Date.now(), data })
  else dataCache.delete(id)
  return data
}

export function clearPosterCache(): void {
  dataCache.clear()
}
