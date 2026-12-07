import fs from 'node:fs'
import path from 'node:path'
import type { DownloadQuality, Segment, TaskCreateInput, TaskMeta } from '@shared/types'
import { run, which, version } from './proc'
import { getSettings } from './settings'
import { dirs, safeFileName } from './storage'
import { parseSubtitle } from './subtitles'
import { ffmpegBin } from './media'
import { imageMime, imageMimeOfFile, isBlankImage, isUsableImage } from './image'

const QUALITY_LABEL: Record<DownloadQuality, string> = {
  audio: '仅音轨（体积最小，最快）',
  lowest: '最低画质（≤360p）',
  medium: '中等画质（≤720p）',
  highest: '最高画质'
}

/**
 * 画质 → yt-dlp format 选择器。
 * 每一档都带兜底链：平台没有该档位时退到相邻可选格式，不会直接失败。
 * 转写只需要声音，所以默认 audio 档只拉最低码率音轨。
 */
export function formatSelector(quality: DownloadQuality): string {
  switch (quality) {
    case 'lowest':
      return 'worstvideo[height<=360]+worstaudio/worst[height<=360]/worst'
    case 'medium':
      return 'best[height<=720]/bestvideo[height<=720]+bestaudio/best'
    case 'highest':
      return 'bestvideo*+bestaudio/best'
    case 'audio':
    default:
      return 'worstaudio/worst'
  }
}

export function qualityLabel(quality: DownloadQuality): string {
  return QUALITY_LABEL[quality] || QUALITY_LABEL.audio
}

export interface YtDlp {
  cmd: string
  base: string[]
}

const isWin = process.platform === 'win32'

/** 找到可用的 yt-dlp：用户配置 → PATH → 应用内置 → python -m → pip 安装 → GitHub 下载 */
export async function ensureYtdlp(log?: (s: string) => void): Promise<YtDlp> {
  const s = getSettings().online
  if (s.ytdlpPath) {
    if (fs.existsSync(s.ytdlpPath)) {
      if (/\.py$/i.test(s.ytdlpPath)) return { cmd: which('python3') || 'python3', base: [s.ytdlpPath] }
      return { cmd: s.ytdlpPath, base: [] }
    }
    const w = which(s.ytdlpPath)
    if (w) return { cmd: w, base: [] }
  }

  const fromPath = which('yt-dlp') || which('yt-dlp.exe')
  if (fromPath) return { cmd: fromPath, base: [] }

  const local = path.join(dirs().bin, isWin ? 'yt-dlp.exe' : 'yt-dlp')
  if (fs.existsSync(local)) return { cmd: local, base: [] }

  // python -m yt_dlp
  const py = which('python3') || which('python')
  if (py) {
    const r = await run(py, ['-m', 'yt_dlp', '--version'], { timeoutMs: 25_000 })
    if (r.code === 0) return { cmd: py, base: ['-m', 'yt_dlp'] }

    log?.('未检测到 yt-dlp，尝试通过 pip 安装…')
    const pip = await run(py, ['-m', 'pip', 'install', '--user', '-q', 'yt-dlp'], { timeoutMs: 180_000 })
    const v = await run(py, ['-m', 'yt_dlp', '--version'], { timeoutMs: 25_000 })
    if (v.code === 0) {
      log?.('yt-dlp 安装成功')
      return { cmd: py, base: ['-m', 'yt_dlp'] }
    }
    log?.(`pip 安装失败：${(pip.stderr || '').slice(-160)}`)
  }

  // 直接下载官方单文件二进制
  const url = isWin
    ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
    : process.platform === 'darwin'
      ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos'
      : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp'
  log?.('正在下载 yt-dlp 可执行文件…')
  try {
    const res = await fetch(url, { redirect: 'follow' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    fs.mkdirSync(dirs().bin, { recursive: true })
    fs.writeFileSync(local, buf)
    if (!isWin) fs.chmodSync(local, 0o755)
    log?.('yt-dlp 下载完成')
    return { cmd: local, base: [] }
  } catch (e: any) {
    throw new Error(
      `无法获取 yt-dlp（${e?.message || e}）。\n请手动安装：macOS 执行 brew install yt-dlp，Windows 下载 yt-dlp.exe 放进 ${dirs().bin}，或在设置里指定路径。`
    )
  }
}

function commonArgs(): string[] {
  const s = getSettings().online
  const args = ['--no-warnings', '--no-colors', '--no-check-certificates']
  if (s.proxy) args.push('--proxy', s.proxy)
  if (s.cookieFile && fs.existsSync(s.cookieFile)) args.push('--cookies', s.cookieFile)
  else if (s.cookieBrowser) args.push('--cookies-from-browser', s.cookieBrowser)
  return args
}

export interface OnlineMeta {
  id?: string
  title: string
  durationSec: number
  uploader?: string
  webpageUrl?: string
  isPlaylist?: boolean
  thumbnail?: string
  /** yt-dlp 的 YYYYMMDD */
  uploadDate?: string
  entries?: { url: string; title: string; duration?: number; thumbnail?: string }[]
  extractor?: string
}

export function siteOf(url: string): string | undefined {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '')
    if (host.includes('bilibili')) return 'B站'
    if (host.includes('douyin')) return '抖音'
    if (host.includes('xiaohongshu') || host.includes('xhslink')) return '小红书'
    if (host.includes('youtube') || host.includes('youtu.be')) return 'YouTube'
    if (host.includes('weixin')) return '微信'
    if (host.includes('kuaishou')) return '快手'
    return host
  } catch {
    return undefined
  }
}

/** yt-dlp 的 thumbnails 里常同时有 480x360 / hqdefault / maxres，挑面积最大的可用图 */
function bestThumbnail(j: any): string | undefined {
  const list = Array.isArray(j?.thumbnails) ? j.thumbnails.filter((t: any) => typeof t?.url === 'string') : []
  if (!list.length) return j?.thumbnail || undefined
  const area = (t: any) => (Number(t.width) || 0) * (Number(t.height) || 0)
  const best = list.slice().sort((a: any, b: any) => area(b) - area(a))[0]
  return best?.url || j?.thumbnail || undefined
}

export async function fetchMeta(url: string, signal?: AbortSignal, log?: (s: string) => void): Promise<OnlineMeta> {
  const yt = await ensureYtdlp(log)
  const args = [...yt.base, ...commonArgs(), '-J', '--no-playlist', '--socket-timeout', '20', url]
  const r = await run(yt.cmd, args, { signal, timeoutMs: 120_000 })
  if (r.code !== 0) {
    const tail = (r.stderr || '').split('\n').filter(Boolean).slice(-2).join(' ')
    throw new Error(`链接解析失败：${tail.slice(0, 300) || '未知错误'}`)
  }
  let j: any
  try {
    j = JSON.parse(r.stdout)
  } catch {
    throw new Error('链接解析失败：返回内容不是有效 JSON')
  }
  return {
    id: j.id,
    title: j.title || j.fulltitle || path.basename(url),
    durationSec: Number(j.duration) || 0,
    uploader: j.uploader || j.channel || j.creator,
    webpageUrl: j.webpage_url || url,
    isPlaylist: j._type === 'playlist',
    thumbnail: bestThumbnail(j),
    uploadDate: j.upload_date,
    extractor: j.extractor_key || j.extractor,
    entries: (j.entries || []).map((e: any) => ({
      url: e.webpage_url || e.url,
      title: e.title || e.id,
      duration: Number(e.duration) || 0,
      thumbnail: bestThumbnail(e)
    }))
  }
}

/** 合辑 / 多 P 展开 */
export async function expandUrl(url: string): Promise<{ ok: boolean; items: TaskCreateInput[]; error?: string }> {
  try {
    const yt = await ensureYtdlp()
    const r = await run(yt.cmd, [...yt.base, ...commonArgs(), '-J', '--flat-playlist', '--socket-timeout', '20', url], {
      timeoutMs: 180_000
    })
    if (r.code !== 0) {
      return { ok: false, items: [], error: (r.stderr || '解析失败').split('\n').slice(-2).join(' ').slice(0, 300) }
    }
    const j: any = JSON.parse(r.stdout)
    const max = Math.max(1, getSettings().online.maxItems || 30)
    const entries: any[] = j.entries || []
    if (!entries.length) {
      return {
        ok: true,
        items: [
          {
            kind: 'online',
            source: url,
            title: j.title || url,
            meta: { author: j.uploader, playlistTitle: undefined }
          }
        ]
      }
    }
    const items = entries
      .filter((e) => e && (e.webpage_url || e.url))
      .slice(0, max)
      .map((e) => ({
        kind: 'online' as const,
        source: e.webpage_url || e.url,
        title: e.title || e.id || '未命名',
        meta: {
          author: e.uploader || j.uploader,
          playlistTitle: j.title,
          videoUrl: e.webpage_url || e.url
        } as TaskMeta
      }))
    return { ok: true, items }
  } catch (e: any) {
    return { ok: false, items: [], error: e?.message || String(e) }
  }
}

export interface SubtitleResult {
  segments: Segment[]
  language?: string
  files: string[]
}

const LANG_PRIORITY = ['zh-Hans', 'zh-CN', 'zh', 'yue', 'zh-Hant', 'zh-TW', 'zh-HK', 'en', 'en-US']

/** 尝试抓取平台自带字幕（B 站 CC、YouTube 字幕等），命中即跳过 ASR */
export async function trySubtitles(
  url: string,
  workdir: string,
  opts: { signal?: AbortSignal; log?: (s: string) => void } = {}
): Promise<SubtitleResult | null> {
  const yt = await ensureYtdlp(opts.log)
  fs.mkdirSync(workdir, { recursive: true })
  const outTpl = path.join(workdir, 'sub.%(ext)s')
  const args = [
    ...yt.base,
    ...commonArgs(),
    '--skip-download',
    '--write-subs',
    '--write-auto-subs',
    '--sub-langs',
    LANG_PRIORITY.join(','),
    '--sub-format',
    'vtt/srt',
    '--convert-subs',
    'vtt',
    '--no-playlist',
    '-o',
    outTpl,
    url
  ]
  opts.log?.('查询平台自带字幕…')
  await run(yt.cmd, args, { signal: opts.signal, timeoutMs: 120_000 })
  if (opts.signal?.aborted) throw new Error('已取消')

  const files = fs.existsSync(workdir)
    ? fs.readdirSync(workdir).filter((f) => /\.(vtt|srt)$/i.test(f))
    : []
  if (!files.length) {
    opts.log?.('平台未提供字幕，转入语音识别')
    return null
  }

  const pick = (lang: string) => files.find((f) => f.includes(lang))
  let chosen: string | undefined
  for (const lang of LANG_PRIORITY) {
    chosen = pick(lang)
    if (chosen) break
  }
  chosen = chosen || files[0]
  // 手工字幕优先于 auto
  const manual = files.find((f) => f.includes(chosen!) && !/auto|orig/.test(f))
  const file = manual || chosen!
  const raw = fs.readFileSync(path.join(workdir, file), 'utf-8')
  const segments = parseSubtitle(raw)
  if (!segments.length) return null
  opts.log?.(`命中平台字幕：${file}（${segments.length} 条）`)
  return { segments, language: file.split('.').slice(-2, -1)[0], files }
}

export interface DownloadResult {
  file: string
  title: string
  durationSec: number
}

/** 下载音频（或按画质设置下载视频，转写后再清理） */
export async function downloadAudio(
  url: string,
  workdir: string,
  durationSec: number,
  opts: { signal?: AbortSignal; log?: (s: string) => void; onProgress?: (r: number) => void } = {}
): Promise<DownloadResult> {
  const yt = await ensureYtdlp(opts.log)
  fs.mkdirSync(workdir, { recursive: true })
  const quality = getSettings().online.downloadQuality || 'audio'
  // 一律先下到临时目录：取消/失败留下的半截文件随临时目录一起清掉，
  // 也避免多个并发任务往同一个用户目录里写同名文件。
  const outTpl = path.join(workdir, 'audio.%(ext)s')
  const args = [
    ...yt.base,
    ...commonArgs(),
    '-f',
    formatSelector(quality),
    '--no-playlist',
    '--newline',
    '--progress',
    '--no-part',
    '--socket-timeout',
    '30',
    '--retries',
    '3',
    '-o',
    outTpl,
    '--print',
    'after_move:filepath',
    '--print',
    'before_dl:__TITLE__%(title)s',
    url
  ]
  opts.log?.(`下载画质：${qualityLabel(quality)}`)

  let title = ''
  let savedPath = ''
  let lastPct = 0
  const r = await run(yt.cmd, args, {
    signal: opts.signal,
    timeoutMs: 1000 * 60 * 60,
    onStdout: (line) => {
      const p = /\[download\]\s+([\d.]+)%/.exec(line)
      if (p) {
        const pct = Number(p[1]) / 100
        if (pct - lastPct > 0.01) {
          lastPct = pct
          opts.onProgress?.(pct)
        }
        if (Math.round(pct * 100) % 25 === 0) opts.log?.(`下载中 ${(pct * 100).toFixed(0)}%`)
      }
      const fmt = /\[info\]\s+[\w-]+:\s+Downloading\s+(.+?)\s+format/i.exec(line)
      if (fmt) opts.log?.(`选中格式：${fmt[1].slice(0, 80)}`)
      if (line.startsWith('__TITLE__')) title = line.replace('__TITLE__', '').trim()
      // --print after_move:filepath 会打一行绝对路径，最可靠
      if (!savedPath && (line.startsWith('/') || /^[A-Za-z]:[\\/]/.test(line))) {
        const candidate = line.trim()
        try {
          if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) savedPath = candidate
        } catch {}
      }
    }
  })
  if (opts.signal?.aborted) throw new Error('已取消')
  if (r.code !== 0) {
    const tail = (r.stderr || '').split('\n').filter(Boolean).slice(-2).join(' ')
    throw new Error(`音频下载失败：${tail.slice(0, 300) || '未知错误'}`)
  }

  let file = savedPath
  if (!file || !fs.existsSync(file)) {
    const candidates = fs
      .readdirSync(workdir)
      .filter((f) => f.startsWith('audio.') && !/\.(part|ytdl|json|vtt|srt|jpg|jpeg|png|webp|avif)$/i.test(f))
      .map((f) => path.join(workdir, f))
      .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)
    if (!candidates.length) throw new Error('下载完成但未找到媒体文件')
    file = candidates[0]
  }

  // 用户指定了下载目录：转写前就把文件挪过去，文件名用视频标题
  const target = resolveDownloadDir(workdir, opts.log)
  if (target.custom) {
    const moved = moveInto(file, target.dir, title || titleFromFile(file))
    if (moved) {
      file = moved
    } else {
      opts.log?.(`无法写入 ${target.dir}，文件先留在临时目录`)
    }
  }
  return { file, title, durationSec }
}

function titleFromFile(file: string): string {
  return path.basename(file).replace(/^audio\./, '').replace(/\.[^.]+$/, '') || `VideoScope-${Date.now()}`
}

/** 把标题变成安全的文件名：去掉各平台非法字符，保留中文，限制长度 */
export function safeMediaName(title: string, ext: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .trim()
  // 按码点截断，避免把 emoji / 生僻字的代理对切坏
  const base = [...cleaned].slice(0, 120).join('').trim()
  return `${base || `VideoScope-${Date.now()}`}${ext.startsWith('.') ? ext : `.${ext}`}`
}

/** 移动文件到目标目录；跨磁盘（外接硬盘）时退回复制 + 删除 */
function moveInto(src: string, dir: string, title: string): string | null {
  try {
    const ext = path.extname(src) || ''
    let dest = path.join(dir, safeMediaName(title, ext))
    if (path.resolve(dest) === path.resolve(src)) return src
    // Windows 的 rename 不能覆盖已存在的文件；同名旧文件先删掉，删不掉就换个名字
    if (fs.existsSync(dest)) {
      try {
        fs.unlinkSync(dest)
      } catch {
        dest = path.join(dir, `${path.basename(dest, ext)} ${Date.now() % 100000}${ext}`)
      }
    }
    try {
      fs.renameSync(src, dest)
    } catch (e: any) {
      if (e?.code !== 'EXDEV') throw e
      fs.copyFileSync(src, dest)
      fs.unlinkSync(src)
    }
    return dest
  } catch {
    return null
  }
}

/**
 * 抓取平台封面。优先直接用 yt-dlp 给的 thumbnail（带 Referer，B 站/小红书会校验来源），
 * 失败再让 yt-dlp 自己写一份缩略图。
 */
export async function fetchThumbnail(
  url: string,
  workdir: string,
  directUrl?: string,
  opts: { signal?: AbortSignal; log?: (s: string) => void } = {}
): Promise<string | null> {
  fs.mkdirSync(workdir, { recursive: true })
  const out = path.join(workdir, 'poster.jpg')

  // 旧的错误页/半截文件不能留着冒充本次结果
  for (const f of fs.readdirSync(workdir)) {
    if (/^poster\.(jpe?g|png|webp|avif|part)$/i.test(f)) {
      try {
        fs.unlinkSync(path.join(workdir, f))
      } catch {}
    }
  }

  if (directUrl) {
    // B 站 / YouTube 给的常是 http 图，先试 https，失败再用原地址
    const candidates = [...new Set([directUrl.replace(/^http:\/\//i, 'https://'), directUrl])]
    for (const candidate of candidates) {
      try {
        let referer = 'https://www.bilibili.com'
        try {
          referer = new URL(url).origin
        } catch {}
        const res = await fetch(candidate, {
          signal: opts.signal,
          headers: {
            Referer: referer,
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36',
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
          }
        })
        const buf = Buffer.from(await res.arrayBuffer())
        // 很多平台 403/412 会回一张 >2KB 的 HTML，必须看文件头而不是看体积
        if (!res.ok || buf.byteLength <= 256 || !imageMime(buf)) continue
        fs.writeFileSync(out, buf)
        // 透明 / 纯色占位图不算封面，继续找下一个候选
        if (!(await isBlankImage(out, opts.signal))) return out
      } catch {
        /* 继续下一个候选 */
      }
    }
  }

  try {
    const yt = await ensureYtdlp(opts.log)
    await run(
      yt.cmd,
      [
        ...yt.base,
        ...commonArgs(),
        '--skip-download',
        '--write-thumbnail',
        '--convert-thumbnails',
        'jpg',
        '--no-playlist',
        '-o',
        path.join(workdir, 'poster.%(ext)s'),
        url
      ],
      { signal: opts.signal, timeoutMs: 90_000 }
    )
    // 可能有多个候选，挑最大的那个有效图片
    const found = fs
      .readdirSync(workdir)
      .filter((f) => /^poster\.(jpe?g|png|webp|avif)$/i.test(f))
      .map((f) => path.join(workdir, f))
      .filter((f) => !!imageMimeOfFile(f))
      .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)
    if (found.length) {
      if (found[0] !== out) fs.copyFileSync(found[0], out)
      if (!(await isBlankImage(out, opts.signal))) return out
    }
  } catch {
    /* 平台不给封面 */
  }
  return null
}

/** 直连 m3u8 / 直链媒体：不经过 yt-dlp，交给 ffmpeg 边拉边转 */
export function isDirectStream(url: string): boolean {
  return /\.(m3u8|mpd|mp4|m4a|mp3|flac|wav|aac)(\?|$)/i.test(url)
}

export async function ytdlpStatus(): Promise<{ ok: boolean; path: string; version?: string; error?: string }> {
  try {
    const yt = await ensureYtdlp()
    const v = version(yt.cmd, [...yt.base, '--version'], 20_000)
    return { ok: !!v, path: yt.cmd, version: v || undefined }
  } catch (e: any) {
    return { ok: false, path: '', error: e?.message || String(e) }
  }
}

export function workdirFor(id: string): string {
  const dir = path.join(dirs().cache, 'tasks', safeFileName(id, 40))
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** 展开用户手输的 ~ / 开头的路径，避免把字面量 "~" 当目录名 */
function expandHome(p: string): string {
  if (!/^~(?=$|[\\/])/.test(p)) return p
  return path.join(process.env.HOME || process.env.USERPROFILE || '', p.slice(1))
}

/**
 * 下载落盘位置。
 * - 用户指定了目录：直接用（不存在就创建），文件名用视频标题
 * - 留空：落在任务的临时工作目录，转写后按 keepAudio 清理
 */
export function downloadDirInfo(): { dir: string; defaultDir: string; custom: boolean } {
  const defaultDir = path.join(dirs().cache, 'tasks')
  const raw = (getSettings().online.downloadDir || '').trim()
  const custom = raw ? expandHome(raw) : ''
  const dir = custom || defaultDir
  try {
    fs.mkdirSync(dir, { recursive: true })
  } catch {}
  return { dir, defaultDir, custom: !!custom }
}

/** 真正可用的下载目录：自定义目录不可写时退回临时目录，不让整条任务失败 */
function resolveDownloadDir(workdir: string, log?: (s: string) => void): { dir: string; custom: boolean } {
  const info = downloadDirInfo()
  if (!info.custom) return { dir: workdir, custom: false }
  try {
    fs.accessSync(info.dir, fs.constants.W_OK)
    return { dir: info.dir, custom: true }
  } catch (e: any) {
    log?.(`下载目录不可用（${info.dir}），本次退回临时目录：${e?.message || e}`)
    return { dir: workdir, custom: false }
  }
}

/**
 * 平台封面缺失 / 是透明占位图时的兜底：只解析出最低画质直链，用 ffmpeg 抽一帧。
 * 不下载整段视频，所以默认"仅音轨"模式也不会为此付出多少流量。
 */
export async function fetchVideoFrame(
  url: string,
  workdir: string,
  opts: { signal?: AbortSignal; log?: (s: string) => void } = {}
): Promise<string | null> {
  fs.mkdirSync(workdir, { recursive: true })
  const out = path.join(workdir, 'frame.jpg')
  try {
    const yt = await ensureYtdlp(opts.log)
    const r = await run(
      yt.cmd,
      [
        ...yt.base,
        ...commonArgs(),
        '-f',
        'worstvideo[ext=mp4]/worst[ext=mp4]/worst',
        '-g',
        '--no-playlist',
        '--socket-timeout',
        '15',
        url
      ],
      { signal: opts.signal, timeoutMs: 60_000 }
    )
    const direct = r.stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find((s) => /^https?:\/\//i.test(s))
    if (!direct) return null

    let referer = 'https://www.bilibili.com/'
    try {
      referer = `${new URL(url).origin}/`
    } catch {}
    const headers = `Referer: ${referer}\r\nUser-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36\r\n`
    const f = await run(
      ffmpegBin(),
      [
        '-hide_banner',
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-headers',
        headers,
        '-ss',
        '0',
        '-i',
        direct,
        '-frames:v',
        '1',
        '-vf',
        'scale=480:-2',
        '-q:v',
        '4',
        out
      ],
      { signal: opts.signal, timeoutMs: 60_000 }
    )
    if (f.code === 0 && isUsableImage(out, 0)) return out
  } catch {
    /* 平台不给视频流 */
  }
  return null
}
