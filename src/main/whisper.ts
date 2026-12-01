import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Segment } from '@shared/types'
import { run, which, version } from './proc'
import { getSettings } from './settings'
import { dirs } from './storage'
import { ffmpegBin } from './media'

export interface TranscribeRequest {
  audioPath: string
  durationSec: number
  language?: string
  signal?: AbortSignal
  onProgress?: (ratio: number, message: string) => void
  onLog?: (line: string) => void
}

export interface TranscribeResult {
  segments: Segment[]
  engine: string
  language?: string
}

export interface EngineStatus {
  ok: boolean
  path: string
  version?: string
  error?: string
}

/* ------------------------------ 引擎探测 ------------------------------ */

const CLI_CANDIDATES = [
  'whisper-cli',
  'whisper-cpp',
  'whisper',
  'main',
  '/opt/homebrew/bin/whisper-cli',
  '/usr/local/bin/whisper-cli',
  '/opt/homebrew/bin/whisper-cpp'
]

export function findWhisperCli(): string | null {
  const s = getSettings().whisper
  if (s.cliPath && fs.existsSync(s.cliPath)) return s.cliPath
  if (s.cliPath) {
    const w = which(s.cliPath)
    if (w) return w
  }
  for (const c of CLI_CANDIDATES) {
    const w = which(c)
    if (w) return w
  }
  return null
}

export function modelDir(): string {
  return dirs().models
}

export function resolveModelPath(): string | null {
  const s = getSettings().whisper
  if (s.modelPath && fs.existsSync(s.modelPath)) return s.modelPath
  const dir = modelDir()
  const prefer = [
    `ggml-${s.model}.bin`,
    'ggml-large-v3-turbo.bin',
    'ggml-large-v3.bin',
    'ggml-medium.bin',
    'ggml-small.bin',
    'ggml-base.bin',
    'ggml-tiny.bin'
  ]
  for (const f of prefer) {
    const p = path.join(dir, f)
    if (fs.existsSync(p)) return p
  }
  const any = fs.readdirSync(dir).find((f) => f.startsWith('ggml-') && f.endsWith('.bin'))
  return any ? path.join(dir, any) : null
}

export async function listModels(): Promise<{ name: string; path: string; sizeBytes: number }[]> {
  const dir = modelDir()
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('ggml-') && f.endsWith('.bin'))
    .map((f) => {
      const p = path.join(dir, f)
      return { name: f.replace(/^ggml-/, '').replace(/\.bin$/, ''), path: p, sizeBytes: fs.statSync(p).size }
    })
}

export function findPython(): string | null {
  const s = getSettings().whisper
  if (s.pythonPath && fs.existsSync(s.pythonPath)) return s.pythonPath
  if (s.pythonPath) {
    const w = which(s.pythonPath)
    if (w) return w
  }
  for (const c of ['python3', 'python']) {
    const w = which(c)
    if (w) return w
  }
  return null
}

export async function checkWhisperCpp(): Promise<EngineStatus> {
  const cli = findWhisperCli()
  if (!cli) {
    return {
      ok: false,
      path: '',
      error: '未检测到 whisper.cpp。macOS 可执行 brew install whisper-cpp，或在设置里指定 whisper-cli 绝对路径。'
    }
  }
  const v = version(cli, ['-h'])
  const model = resolveModelPath()
  if (!model) {
    return {
      ok: false,
      path: cli,
      version: v || undefined,
      error: 'whisper.cpp 已就绪，但缺少模型文件。可在「设置 → 语音识别」一键下载 ggml 模型。'
    }
  }
  return { ok: true, path: cli, version: v || undefined }
}

export async function checkFasterWhisper(): Promise<EngineStatus> {
  const py = findPython()
  if (!py) return { ok: false, path: '', error: '未检测到 python3' }
  const r = await run(py, ['-c', 'import faster_whisper,sys;sys.stdout.write(faster_whisper.__version__)'], {
    timeoutMs: 20_000
  })
  if (r.code !== 0) {
    return {
      ok: false,
      path: py,
      error: '未安装 faster-whisper（pip install faster-whisper）'
    }
  }
  return { ok: true, path: py, version: r.stdout.trim() ? `faster-whisper ${r.stdout.trim()}` : undefined }
}

/* ------------------------------ 文本清理 ------------------------------ */

function cleanText(t: string): string {
  return t
    .replace(/\[[^\]]{0,12}\]|\([^)]{0,12}\)|（[^）]{0,12}）/g, '')
    .replace(/[♪♫]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^(字幕由|字幕制作|请不吝点赞|订阅|关注|明镜与点点栏目)[^。]{0,30}$/g, '')
    .trim()
}

/** token 级输出只需要清理，不能再合并 —— 合并会把停顿信息吃掉 */
function cleanTokens(segs: Segment[]): Segment[] {
  const out: Segment[] = []
  for (const s of segs) {
    const text = cleanText(s.text || '')
    if (!text) continue
    out.push({
      start: Math.max(0, Number(s.start) || 0),
      end: Math.max((Number(s.start) || 0) + 0.04, Number(s.end) || 0),
      text
    })
  }
  return out
}

function normalize(segs: Segment[]): Segment[] {
  const out: Segment[] = []
  for (const s of segs) {
    const text = cleanText(s.text || '')
    if (!text) continue
    const start = Math.max(0, Number(s.start) || 0)
    const end = Math.max(start + 0.2, Number(s.end) || start + 0.5)
    const prev = out[out.length - 1]
    // 合并过碎的片段（Whisper 在中文上常吐 1~3 字）
    if (prev && start - prev.end < 0.15 && (prev.text + text).length < 40) {
      prev.text = `${prev.text}${/[\u4e00-\u9fa5]$/.test(prev.text) ? '' : ' '}${text}`.trim()
      prev.end = end
      continue
    }
    out.push({ start, end, text })
  }
  // 中文不加空格更自然，这里做一次轻量修正
  return out.map((s) => ({ ...s, text: s.text.replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, '$1$2') }))
}

/* --------------------------- 速度参数（自适应） --------------------------- */

export interface AsrPlan {
  threads: number
  beam: number
  parallel: number
}

let flashSupport: boolean | null = null

/** 老版本 whisper.cpp 没有 -fa，传了会直接报错，所以先探测一次 */
function supportsFlash(cli: string): boolean {
  if (flashSupport !== null) return flashSupport
  try {
    const r = runSyncHelp(cli)
    flashSupport = /--flash-attn|(^|\s)-fa(\s|,|$)/m.test(r)
  } catch {
    flashSupport = false
  }
  return flashSupport
}

function runSyncHelp(cli: string): string {
  try {
    // 用 -h 的输出做能力探测，只跑一次
    const { spawnSync } = require('node:child_process') as typeof import('node:child_process')
    const r = spawnSync(cli, ['-h'], { encoding: 'utf-8', timeout: 5000 })
    return `${r.stdout || ''}${r.stderr || ''}`
  } catch {
    return ''
  }
}

/**
 * 线程/解码/并行策略：
 * - Apple Silicon 的 os.cpus() 会把 P/E 核都算上，全给 whisper 反而抢核；
 *   默认取「逻辑核数 - 2」，并限制在 4~8 之间。
 * - 并行分段只在 CPU 推理的平台上明显有益（Windows/Linux）；macOS 走 Metal，
 *   多个进程会抢同一个 GPU，实测反而更慢，所以默认 1 段。
 */
export function resolvePlan(durationSec: number): AsrPlan {
  const s = getSettings().whisper
  const cores = Math.max(2, os.cpus().length || 4)
  const autoThreads = Math.max(2, Math.min(8, cores - 2))

  let parallel = Number(s.parallel) || 0
  if (parallel <= 0) {
    const gpu = process.platform === 'darwin'
    parallel = !gpu && durationSec >= 180 && cores >= 8 ? Math.min(3, Math.floor(cores / 3)) : 1
  }
  parallel = Math.max(1, Math.min(6, parallel))
  // 分段多时，单进程线程数要相应减少，否则会互相抢核
  const threads = Math.max(1, Math.floor((s.threads > 0 ? s.threads : autoThreads) / (parallel > 1 ? 2 : 1)))
  return { threads: Math.max(1, Math.min(16, threads)), beam: s.fast === false ? 5 : 1, parallel }
}

/* ------------------------------ VAD 模型 ------------------------------ */

const VAD_FILE = 'ggml-silero-v5.1.2.bin'
const VAD_URLS = [
  `https://hf-mirror.com/ggml-org/whisper-vad/resolve/main/${VAD_FILE}`,
  `https://huggingface.co/ggml-org/whisper-vad/resolve/main/${VAD_FILE}`
]
let vadAttempted = false

/** VAD 模型只有 864KB，第一次识别时顺手拿一份；失败就静默跳过 */
async function ensureVadModel(): Promise<string | null> {
  const dir = modelDir()
  const local = path.join(dir, VAD_FILE)
  if (fs.existsSync(local) && fs.statSync(local).size > 1024) return local
  try {
    const any = fs.readdirSync(dir).find((f) => /silero.*\.bin$/i.test(f))
    if (any) return path.join(dir, any)
  } catch {}
  if (vadAttempted) return null
  vadAttempted = true
  for (const url of VAD_URLS) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) continue
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.byteLength < 10_000) continue
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(local, buf)
      return local
    } catch {}
  }
  return null
}

/* --------------------------- 识别串行闸门 --------------------------- */

/**
 * 同一时刻只允许一个 whisper 进程。
 * 原因：macOS 上 whisper.cpp 走 Metal，两个进程会抢同一个 GPU，
 * 实测并发后每个任务的耗时几乎翻倍（5 分钟视频 44s → 80s+）。
 * 下载、解码仍然可以并发，只有识别排队。
 */
let asrBusy = false
const asrQueue: (() => void)[] = []

async function acquireAsr(onWait?: () => void): Promise<() => void> {
  if (!asrBusy) {
    asrBusy = true
    return releaseAsr
  }
  onWait?.()
  await new Promise<void>((resolve) => asrQueue.push(resolve))
  return releaseAsr
}

function releaseAsr(): void {
  const next = asrQueue.shift()
  if (next) next()
  else asrBusy = false
}

/* ----------------------------- whisper.cpp ----------------------------- */

interface OneResult {
  segments: Segment[]
  language?: string
}

async function runWhisperOnce(
  opts: {
    cli: string
    model: string
    audio: string
    offset: number
    lang: string
    threads: number
    beam: number
    outPrefix: string
    vadModel?: string | null
    signal?: AbortSignal
    onProgress?: (ratio: number) => void
    onLog?: (line: string) => void
  }
): Promise<OneResult> {
  const args = [
    '-m',
    opts.model,
    '-f',
    opts.audio,
    '-l',
    opts.lang,
    '-t',
    String(opts.threads),
    '-bs',
    String(opts.beam),
    // -ojf：完整 JSON，带 token 级时间戳。段级时间戳首尾相接，拿不到停顿，
    // 只有 token 间隙才能判断"这里到底停了一下没有"。
    '-ojf',
    '-of',
    opts.outPrefix,
    '-pp'
  ]
  if (supportsFlash(opts.cli)) args.push('-fa')
  // -vsd 500：静音超过 500ms 才切，避免 VAD 在词与词之间切碎、把停顿信息弄乱
  if (opts.vadModel) args.push('--vad', '-vm', opts.vadModel, '-vsd', '500')

  let last = 0
  const r = await run(opts.cli, args, {
    signal: opts.signal,
    onStderr: (line) => {
      const m = /progress\s*=\s*(\d+)\s*%/.exec(line)
      if (m) {
        const ratio = Math.min(0.999, Number(m[1]) / 100)
        const now = Date.now()
        if (now - last > 180) {
          last = now
          opts.onProgress?.(ratio)
        }
      }
      if (/error|failed/i.test(line)) opts.onLog?.(line.slice(0, 300))
    }
  })
  if (opts.signal?.aborted) throw new Error('已取消')

  const jsonPath = `${opts.outPrefix}.json`
  if (!fs.existsSync(jsonPath)) {
    const tail = (r.stderr || '').split('\n').filter(Boolean).slice(-3).join(' ')
    throw new Error(`whisper.cpp 执行失败（code=${r.code}）：${tail.slice(0, 300)}`)
  }
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'))
  fs.unlinkSync(jsonPath)
  const list: any[] = raw.transcription || raw.segments || []

  // 优先用 token 级时间戳：段与段之间的 offsets 是首尾相接的，
  // 只有 token 间隙能反映真实停顿（word gap 通常 50~100ms，停顿 400ms+）。
  const tokenSegs: Segment[] = []
  for (const seg of list) {
    const toks: any[] = Array.isArray(seg.tokens) ? seg.tokens : []
    if (!toks.length) {
      const fromMs = seg.offsets?.from ?? seg.start_ms ?? 0
      const toMs = seg.offsets?.to ?? seg.end_ms ?? 0
      tokenSegs.push({
        start: (typeof seg.start === 'number' ? seg.start : fromMs / 1000) + opts.offset,
        end: (typeof seg.end === 'number' ? seg.end : toMs / 1000) + opts.offset,
        text: seg.text || ''
      })
      continue
    }
    for (const t of toks) {
      const text = String(t.text || '')
      if (!text || /^\[_/.test(text)) continue
      const a = Number(t.offsets?.from ?? 0) / 1000
      const b = Number(t.offsets?.to ?? 0) / 1000
      if (!a && !b) continue
      tokenSegs.push({
        start: a + opts.offset,
        end: Math.max(a + 0.04, b) + opts.offset,
        text
      })
    }
  }
  return { segments: tokenSegs, language: raw.result?.language }
}

interface Silence {
  start: number
  end: number
}

/** 用 ffmpeg 找静音区间，切分点落在静音中点上 */
async function detectSilences(input: string, signal?: AbortSignal): Promise<Silence[]> {
  const r = await run(
    ffmpegBin(),
    ['-hide_banner', '-nostdin', '-i', input, '-vn', '-af', 'silencedetect=noise=-32dB:d=0.35', '-f', 'null', '-'],
    { signal, timeoutMs: 1000 * 60 * 10 }
  )
  const out: Silence[] = []
  let cur: number | null = null
  for (const line of (r.stderr || '').split('\n')) {
    const s = /silence_start:\s*(-?[\d.]+)/.exec(line)
    if (s) cur = Math.max(0, Number(s[1]))
    const e = /silence_end:\s*(-?[\d.]+)/.exec(line)
    if (e) {
      const end = Number(e[1])
      out.push({ start: cur ?? Math.max(0, end - 0.35), end })
      cur = null
    }
  }
  return out
}

function snapToSilence(target: number, silences: Silence[], window = 20): number | null {
  let best: { d: number; at: number } | null = null
  for (const s of silences) {
    if (s.end - s.start < 0.2) continue
    const mid = (s.start + s.end) / 2
    const d = Math.abs(mid - target)
    if (d <= window && (!best || d < best.d)) best = { d, at: mid }
  }
  return best ? best.at : null
}

/** 把长音频按静音点切成 n 段，返回 [start, end] 区间 */
async function planCuts(audio: string, duration: number, n: number, signal?: AbortSignal): Promise<[number, number][]> {
  const cuts: number[] = [0]
  if (n > 1) {
    const silences = await detectSilences(audio, signal)
    for (let i = 1; i < n; i++) {
      const target = (duration * i) / n
      const snapped = snapToSilence(target, silences)
      cuts.push(snapped ?? target)
    }
  }
  cuts.push(duration)
  const ranges: [number, number][] = []
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i]
    const b = cuts[i + 1]
    if (b - a >= 1) ranges.push([a, b])
  }
  return ranges
}

async function sliceAudio(
  input: string,
  out: string,
  start: number,
  end: number,
  signal?: AbortSignal
): Promise<void> {
  const r = await run(
    ffmpegBin(),
    ['-hide_banner', '-nostdin', '-y', '-ss', String(start), '-to', String(end), '-i', input, '-c', 'copy', out],
    { signal, timeoutMs: 1000 * 60 * 10 }
  )
  if (r.code !== 0 || !fs.existsSync(out)) {
    throw new Error(`音频切分失败：${(r.stderr || '').split('\n').slice(-2).join(' ').slice(0, 200)}`)
  }
}

async function viaWhisperCpp(req: TranscribeRequest): Promise<TranscribeResult> {
  const cli = findWhisperCli()
  const model = resolveModelPath()
  if (!cli) throw new Error('未找到 whisper.cpp 可执行文件')
  if (!model) throw new Error('未找到 whisper 模型，请先在设置里下载模型')

  const s = getSettings().whisper
  const lang = resolveLanguage(req, s.languages, s.language)
  const plan = resolvePlan(req.durationSec || 0)
  const workdir = path.dirname(req.audioPath)
  const stamp = Date.now()
  const vadModel = s.vad !== false ? await ensureVadModel() : null

  req.onLog?.(
    `whisper.cpp · 模型 ${path.basename(model)} · ${plan.threads} 线程 · ${
      plan.beam === 1 ? '贪心解码' : 'beam=5'
    }${vadModel ? ' · VAD 跳过静音' : ''}${plan.parallel > 1 ? ` · 分 ${plan.parallel} 段并行` : ''}`
  )

  // ---------- 单段 ----------
  if (plan.parallel <= 1 || !req.durationSec) {
    const one = await runWhisperOnce({
      cli,
      model,
      audio: req.audioPath,
      offset: 0,
      lang,
      threads: plan.threads,
      beam: plan.beam,
      outPrefix: path.join(workdir, `asr-${stamp}`),
      vadModel,
      signal: req.signal,
      onLog: req.onLog,
      onProgress: (r) => req.onProgress?.(r, `Whisper 识别中 ${(r * 100).toFixed(0)}%`)
    })
    return { segments: cleanTokens(one.segments), engine: 'whisper.cpp', language: one.language }
  }

  // ---------- 多段并行 ----------
  const ranges = await planCuts(req.audioPath, req.durationSec, plan.parallel, req.signal)
  if (ranges.length <= 1) {
    return viaWhisperCpp({ ...req, durationSec: 0 })
  }
  req.onLog?.(`按静音点切成 ${ranges.length} 段，并行识别`)
  const ratios = new Array(ranges.length).fill(0)
  const report = () => {
    const total = ratios.reduce((a, b) => a + b, 0) / ratios.length
    req.onProgress?.(Math.min(0.995, total), `Whisper 并行识别 ${(total * 100).toFixed(0)}%`)
  }

  const jobs = ranges.map(async ([a, b], i) => {
    const partFile = path.join(workdir, `part-${stamp}-${i}.wav`)
    await sliceAudio(req.audioPath, partFile, a, b, req.signal)
    const res = await runWhisperOnce({
      cli,
      model,
      audio: partFile,
      offset: a,
      lang,
      threads: plan.threads,
      beam: plan.beam,
      outPrefix: path.join(workdir, `asr-${stamp}-${i}`),
      vadModel,
      signal: req.signal,
      onLog: req.onLog,
      onProgress: (r) => {
        ratios[i] = r * ((b - a) / ranges.reduce((x, y) => x + (y[1] - y[0]), 0))
        report()
      }
    })
    try {
      fs.unlinkSync(partFile)
    } catch {}
    return res
  })

  const results = await Promise.all(jobs)
  const segments = results
    .flatMap((r) => r.segments)
    .sort((a, b) => a.start - b.start)
  return {
    segments: cleanTokens(segments),
    engine: `whisper.cpp ×${ranges.length}`,
    language: results.find((r) => r.language)?.language
  }
}

/** 多语（普通话/粤语/英文）交给模型自动判别；单语就用指定语种 */
function resolveLanguage(req: TranscribeRequest, languages: string[], fallback: string): string {
  if (req.language) return req.language
  const list = (languages || []).filter(Boolean)
  if (list.length > 1) return 'auto'
  return list[0] || fallback || 'auto'
}

async function viaFasterWhisper(req: TranscribeRequest): Promise<TranscribeResult> {
  const s = getSettings().whisper
  const py = findPython()
  if (!py) throw new Error('未找到 python3')
  const script = path.join(dirs().cache, 'fw_transcribe.py')
  fs.mkdirSync(path.dirname(script), { recursive: true })
  fs.writeFileSync(
    script,
    `# -*- coding: utf-8 -*-
import sys, json
from faster_whisper import WhisperModel
audio, model_name, lang, duration = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4] or 0)
m = WhisperModel(model_name, device="auto", compute_type="int8")
segs, info = m.transcribe(
    audio,
    language=(lang if lang and lang != "auto" else None),
    vad_filter=True,
    beam_size=1,
    best_of=1,
    condition_on_previous_text=False,
)
for s in segs:
    print(json.dumps({"start": s.start, "end": s.end, "text": s.text}, ensure_ascii=False), flush=True)
`,
    'utf-8'
  )
  const modelName = s.model === 'large-v3-turbo' ? 'large-v3-turbo' : s.model || 'small'
  const lang = resolveLanguage(req, s.languages, s.language)
  const r = await run(py, [script, req.audioPath, modelName, lang, String(req.durationSec || 0)], {
    signal: req.signal,
    timeoutMs: 1000 * 60 * 180,
    onStdout: (line) => {
      const t = line.trim()
      if (!t.startsWith('{')) return
      try {
        const seg = JSON.parse(t)
        if (req.durationSec > 0) {
          req.onProgress?.(Math.min(0.99, seg.end / req.durationSec), `faster-whisper ${((seg.end / req.durationSec) * 100).toFixed(0)}%`)
        }
      } catch {}
    }
  })
  if (req.signal?.aborted) throw new Error('已取消')
  if (r.code !== 0) {
    const tail = (r.stderr || '').split('\n').filter(Boolean).slice(-3).join(' ')
    throw new Error(`faster-whisper 失败：${tail.slice(0, 300)}`)
  }
  const segments: Segment[] = []
  for (const line of r.stdout.split('\n')) {
    const t = line.trim()
    if (!t.startsWith('{')) continue
    try {
      const j = JSON.parse(t)
      segments.push({ start: j.start, end: j.end, text: j.text })
    } catch {}
  }
  return { segments: normalize(segments), engine: `faster-whisper ${modelName}`, language: lang === 'auto' ? undefined : lang }
}

async function viaRemote(req: TranscribeRequest): Promise<TranscribeResult> {
  const s = getSettings().whisper
  if (!s.apiKey) throw new Error('未配置语音识别 API Key')
  const base = (s.apiBase || 'https://api.openai.com/v1').replace(/\/$/, '')
  const buf = fs.readFileSync(req.audioPath)
  if (buf.byteLength > 25 * 1024 * 1024) {
    throw new Error('远程识别接口通常限制 25MB；长音频请改用 whisper.cpp / faster-whisper 本地引擎')
  }
  const form = new FormData()
  form.append('file', new Blob([buf], { type: 'audio/wav' }), path.basename(req.audioPath))
  form.append('model', s.apiModel || 'whisper-1')
  form.append('response_format', 'verbose_json')
  if (s.languages?.length === 1 && s.languages[0] !== 'auto') form.append('language', s.languages[0].slice(0, 2))
  req.onProgress?.(0.2, '上传音频到识别服务…')
  const res = await fetch(`${base}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${s.apiKey}` },
    body: form,
    signal: req.signal
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`识别服务返回 ${res.status}: ${text.slice(0, 300)}`)
  }
  req.onProgress?.(0.9, '解析识别结果…')
  const data: any = await res.json()
  const segs: Segment[] = (data.segments || []).map((x: any) => ({ start: x.start, end: x.end, text: x.text }))
  if (!segs.length && data.text) {
    segs.push({ start: 0, end: req.durationSec || 1, text: data.text })
  }
  return { segments: normalize(segs), engine: `remote:${s.apiModel}`, language: data.language }
}

/** 引擎路由：auto 按 本地 whisper.cpp → faster-whisper → 远程 API 降级 */
export async function transcribe(req: TranscribeRequest): Promise<TranscribeResult> {
  // 识别是重活，串行执行：并发只会让两个任务都变慢（GPU 抢占）
  const release = await acquireAsr(() =>
    req.onLog?.('识别进程排队中（同一时间只跑 1 个，避免抢 GPU）')
  )
  try {
    return await runTranscribe(req)
  } finally {
    release()
  }
}

async function runTranscribe(req: TranscribeRequest): Promise<TranscribeResult> {
  const s = getSettings().whisper
  const engine = s.engine || 'auto'
  const attempts: string[] = []

  const tryEngine = async (name: 'whispercpp' | 'fasterwhisper' | 'remote') => {
    if (name === 'whispercpp') {
      const st = await checkWhisperCpp()
      if (!st.ok) {
        attempts.push(`whisper.cpp: ${st.error}`)
        return null
      }
      return viaWhisperCpp(req)
    }
    if (name === 'fasterwhisper') {
      const st = await checkFasterWhisper()
      if (!st.ok) {
        attempts.push(`faster-whisper: ${st.error}`)
        return null
      }
      req.onLog?.('引擎 faster-whisper')
      return viaFasterWhisper(req)
    }
    if (!s.apiKey) {
      attempts.push('远程识别: 未配置 API Key')
      return null
    }
    req.onLog?.('引擎 远程 ASR API')
    return viaRemote(req)
  }

  const order =
    engine === 'auto'
      ? (['whispercpp', 'fasterwhisper', 'remote'] as const)
      : engine === 'whispercpp'
        ? (['whispercpp'] as const)
        : engine === 'fasterwhisper'
          ? (['fasterwhisper'] as const)
          : (['remote'] as const)

  for (const name of order) {
    const res = await tryEngine(name)
    if (res && res.segments.length) return res
    if (res) attempts.push(`${name}: 未识别到有效语音`)
  }
  throw new Error(
    `没有可用的语音识别引擎。\n${attempts.join('\n')}\n\n建议：macOS 执行 brew install whisper-cpp 并在设置中下载模型，或配置远程 ASR API。`
  )
}
