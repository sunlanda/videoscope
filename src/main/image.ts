import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ffmpegBin } from './media'
import { run } from './proc'

/** 靠文件头识别图片格式，不能信扩展名：平台封面经常是 webp/avif，错误页也可能是 HTML */
export function imageMime(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf.toString('ascii', 1, 4) === 'PNG' &&
    buf.toString('ascii', 4, 8) === '\r\n\x1a\n'
  ) {
    return 'image/png'
  }
  if (buf.length >= 6 && buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif'
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp'
  }
  if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12)
    if (brand === 'avif' || brand === 'avis') return 'image/avif'
  }
  if (buf.length >= 2 && buf.toString('ascii', 0, 2) === 'BM') return 'image/bmp'
  return null
}

export function imageMimeOfFile(file: string): string | null {
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const buf = Buffer.alloc(16)
      const n = fs.readSync(fd, buf, 0, 16, 0)
      return imageMime(buf.subarray(0, n))
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return null
  }
}

export function isUsableImage(file: string, minBytes = 256): boolean {
  try {
    return fs.statSync(file).size > minBytes && !!imageMimeOfFile(file)
  } catch {
    return false
  }
}

/**
 * 判断一张图是不是"空白封面"：B 站有些老视频的 pic 字段就是透明 PNG，
 * 存下来看着像有封面，实际队列里是一片纯色。缩到 24×24 算亮度方差即可，很快。
 */
export async function isBlankImage(file: string, signal?: AbortSignal): Promise<boolean> {
  const tmp = path.join(os.tmpdir(), `vs-px-${process.pid}-${Date.now()}.rgb`)
  try {
    const r = await run(
      ffmpegBin(),
      [
        '-hide_banner',
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-i',
        file,
        '-vf',
        'scale=24:24,format=rgb24',
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        tmp
      ],
      { signal, timeoutMs: 20_000 }
    )
    if (r.code !== 0) return true
    const buf = fs.readFileSync(tmp)
    const n = 24 * 24
    if (buf.length < n * 3) return true
    let min = 255
    let max = 0
    let sum = 0
    let sum2 = 0
    for (let i = 0; i < buf.length; i += 3) {
      const v = (buf[i] * 299 + buf[i + 1] * 587 + buf[i + 2] * 114) / 1000
      if (v < min) min = v
      if (v > max) max = v
      sum += v
      sum2 += v * v
    }
    const mean = sum / n
    const variance = sum2 / n - mean * mean
    return max - min < 12 && variance < 25
  } catch {
    return true
  } finally {
    try {
      fs.unlinkSync(tmp)
    } catch {}
  }
}
