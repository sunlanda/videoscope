import fs from 'node:fs'
import path from 'node:path'
import type { MediaTask, ProgressEvent, TaskCreateInput, TaskLog, TaskStage, Transcript } from '@shared/types'
import { dirs, readJson, uid, writeJson } from './storage'
import { getSettings } from './settings'
import { probeMedia, extractAudio } from './media'
import { transcribe } from './whisper'
import { getTranscript, saveTranscript, transcriptFromTask } from './transcripts'
import { downloadAudio, fetchMeta, isDirectStream, siteOf, trySubtitles, workdirFor } from './online'
import { clearPosterCache, makePoster } from './poster'

type Emit = (e: ProgressEvent) => void

const LOG_LIMIT = 300

/** 总体进度权重表（每个阶段在总进度中的占比） */
function stageRange(kind: 'local' | 'online', stage: TaskStage): [number, number] {
  if (kind === 'local') {
    const map: Partial<Record<TaskStage, [number, number]>> = {
      probe: [0, 0.04],
      extract: [0.04, 0.16],
      transcribe: [0.16, 0.96],
      save: [0.96, 1]
    }
    return map[stage] || [0, 1]
  }
  const map: Partial<Record<TaskStage, [number, number]>> = {
    probe: [0, 0.04],
    subtitle: [0.04, 0.1],
    download: [0.04, 0.4],
    extract: [0.4, 0.5],
    transcribe: [0.5, 0.96],
    save: [0.96, 1]
  }
  return map[stage] || [0, 1]
}

export class TaskManager {
  private tasks = new Map<string, MediaTask>()
  private controllers = new Map<string, AbortController>()
  private emit: Emit = () => {}
  private saveTimer: NodeJS.Timeout | null = null

  constructor() {
    const saved = readJson<MediaTask[]>(path.join(dirs().root, 'tasks.json'), [])
    for (const t of saved) {
      // 上次退出时未完成的任务重新排队
      if (t.status === 'running') {
        t.status = 'queued'
        t.message = '应用重启，已重新排队'
      }
      t.logs = t.logs || []
      this.tasks.set(t.id, t)
    }
  }

  setEmitter(fn: Emit): void {
    this.emit = fn
  }

  list(): MediaTask[] {
    return [...this.tasks.values()].sort((a, b) => b.createdAt - a.createdAt)
  }

  get(id: string): MediaTask | undefined {
    return this.tasks.get(id)
  }

  create(inputs: TaskCreateInput[]): MediaTask[] {
    const created: MediaTask[] = []
    for (const input of inputs) {
      const t: MediaTask = {
        id: uid('t_'),
        kind: input.kind,
        source: input.source,
        title:
          input.title ||
          (input.kind === 'local'
            ? path.basename(input.source).replace(/\.[^.]+$/, '')
            : siteOf(input.source) || '在线视频'),
        site: input.kind === 'online' ? siteOf(input.source) : undefined,
        status: 'queued',
        stage: 'idle',
        progress: 0,
        logs: [],
        createdAt: Date.now(),
        sourceFile: input.kind === 'local' ? input.source : undefined,
        meta: input.meta
      }
      this.addLog(t, input.kind === 'local' ? `加入队列：${path.basename(input.source)}` : `加入队列：${input.source}`, 'info')
      this.tasks.set(t.id, t)
      created.push(t)
      this.emit({ type: 'task:created', task: t })
    }
    this.persist()
    this.pump()
    return created
  }

  cancel(id: string): void {
    const t = this.tasks.get(id)
    if (!t) return
    if (t.status === 'queued') {
      t.status = 'canceled'
      t.message = '已取消'
      t.finishedAt = Date.now()
      this.addLog(t, '已取消（未开始）', 'warn')
      this.touch(t)
      this.pump()
      return
    }
    const c = this.controllers.get(id)
    c?.abort()
    this.addLog(t, '正在取消…', 'warn')
  }

  retry(id: string): void {
    const t = this.tasks.get(id)
    if (!t || t.status === 'running' || t.status === 'queued') return
    t.status = 'queued'
    t.stage = 'idle'
    t.progress = 0
    t.error = undefined
    t.message = '重新排队'
    t.finishedAt = undefined
    t.logs = []
    t.transcriptId = undefined
    t.sourceFile = t.kind === 'local' ? t.source : undefined
    this.addLog(t, '重新开始解析', 'stage')
    this.touch(t)
    this.pump()
  }

  remove(id: string): void {
    this.cancel(id)
    this.tasks.delete(id)
    this.emit({ type: 'task:removed', taskId: id })
    this.persist()
  }

  /** 渲染层按需取封面时也要回写，避免 tasks.json 里没有 poster 字段 */
  setPoster(id: string, poster: string): void {
    const t = this.tasks.get(id)
    if (!t || t.poster === poster) return
    t.poster = poster
    this.touch(t)
  }

  /**
   * 源文件在哪：在线任务返回 yt-dlp 落盘的音视频，本地任务直接是原文件。
   * 文件可能已经被清理（关闭「保留下载的音频」时），所以同时给出所在目录。
   */
  sourceFile(id: string): { path: string | null; exists: boolean; dir: string | null } {
    const t = this.tasks.get(id)
    if (!t) return { path: null, exists: false, dir: null }
    const p = t.sourceFile || (t.kind === 'local' ? t.source : null)
    if (!p) return { path: null, exists: false, dir: null }
    let exists = false
    try {
      exists = fs.existsSync(p)
    } catch {}
    return { path: p, exists, dir: exists ? path.dirname(p) : workdirFor(t.id) }
  }

  clearFinished(): void {
    for (const [id, t] of this.tasks) {
      if (t.status === 'done' || t.status === 'error' || t.status === 'canceled') {
        if (t.status === 'done' && t.transcriptId) continue // 保留已完成，避免误删记录
        this.tasks.delete(id)
        this.emit({ type: 'task:removed', taskId: id })
      }
    }
    this.persist()
  }

  /* ------------------------------ 内部 ------------------------------ */

  private addLog(t: MediaTask, text: string, level: TaskLog['level'] = 'info'): void {
    const log: TaskLog = { t: Date.now(), level, text: text.slice(0, 500) }
    t.logs.push(log)
    if (t.logs.length > LOG_LIMIT) t.logs = t.logs.slice(-LOG_LIMIT)
    this.emit({ type: 'task:log', taskId: t.id, log })
  }

  private touch(t: MediaTask): void {
    t.logs = t.logs
    this.emit({ type: 'task:update', task: { ...t, logs: [] } })
    this.persistDebounced()
  }

  private setStage(t: MediaTask, stage: TaskStage, message?: string): void {
    t.stage = stage
    t.message = message
    this.addLog(t, message || stage, 'stage')
    this.touch(t)
  }

  private setProgress(t: MediaTask, ratioInStage: number, message?: string): void {
    const [a, b] = stageRange(t.kind, t.stage)
    t.progress = Math.min(0.999, a + Math.max(0, Math.min(1, ratioInStage)) * (b - a))
    if (message) t.message = message
    this.touch(t)
  }

  private persistDebounced(): void {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.persist()
    }, 500)
  }

  private persist(): void {
    try {
      const all = [...this.tasks.values()].map((t) => ({ ...t, logs: t.logs.slice(-80) }))
      writeJson(path.join(dirs().root, 'tasks.json'), all)
    } catch {}
  }

  private pump(): void {
    const running = [...this.tasks.values()].filter((t) => t.status === 'running').length
    const limit = Math.max(1, getSettings().concurrency || 2)
    if (running >= limit) return
    const next = [...this.tasks.values()]
      .filter((t) => t.status === 'queued')
      .sort((a, b) => a.createdAt - b.createdAt)[0]
    if (!next) return
    void this.run(next)
    if (running + 1 < limit) setTimeout(() => this.pump(), 50)
  }

  private async run(t: MediaTask): Promise<void> {
    const ctrl = new AbortController()
    this.controllers.set(t.id, ctrl)
    t.status = 'running'
    t.stage = 'probe'
    t.progress = 0.01
    t.startedAt = Date.now()
    t.finishedAt = undefined
    t.error = undefined
    this.touch(t)

    const workdir = workdirFor(t.id)
    // 封面在后台生成，不阻塞主流水线；完成时补一次界面刷新
    let posterJob: Promise<string | null> = Promise.resolve(null)
    const startPoster = (thumbUrl?: string) => {
      if (!getSettings().online.fetchThumbnail && t.kind === 'online') return
      posterJob = makePoster({
        taskId: t.id,
        kind: t.kind,
        source: t.source,
        durationSec: t.durationSec,
        thumbUrl,
        workdir,
        signal: ctrl.signal,
        onLog: (s) => this.addLog(t, s)
      })
        .then((p) => {
          if (p) {
            t.poster = p
            clearPosterCache()
            this.touch(t)
            // 封面可能比文稿晚几秒，补写进已经落盘的文稿里
            if (t.transcriptId) {
              const tr = getTranscript(t.transcriptId)
              if (tr && !tr.poster) {
                tr.poster = p
                saveTranscript(tr)
              }
            }
          }
          return p
        })
        .catch(() => null)
    }

    try {
      let result: { segments: any[]; engine?: string; language?: string } | null = null
      let duration = t.durationSec || 0

      /* ----------------------------- 线上流程 ----------------------------- */
      if (t.kind === 'online') {
        const direct = isDirectStream(t.source) && !/bilibili|douyin|xiaohongshu/i.test(t.source)
        if (!direct) {
          this.setStage(t, 'probe', '解析链接元信息…')
          const meta = await fetchMeta(t.source, ctrl.signal, (s) => this.addLog(t, s))
          duration = meta.durationSec || duration
          if (meta.title) t.title = meta.title
          const publishedAt = meta.uploadDate
            ? `${meta.uploadDate.slice(0, 4)}-${meta.uploadDate.slice(4, 6)}-${meta.uploadDate.slice(6, 8)}`
            : undefined
          t.meta = {
            ...(t.meta || {}),
            author: meta.uploader,
            videoUrl: meta.webpageUrl || t.source,
            thumbnail: meta.thumbnail,
            publishedAt
          }
          t.durationSec = duration
          this.addLog(t, `标题：${t.title}${duration ? ` · ${Math.round(duration / 60)} 分钟` : ''}`)
          this.setProgress(t, 1, '元信息就绪')
          startPoster(meta.thumbnail)

          if (getSettings().online.preferSubtitle) {
            this.setStage(t, 'subtitle', '尝试获取平台字幕…')
            const subs = await trySubtitles(t.source, workdir, {
              signal: ctrl.signal,
              log: (s) => this.addLog(t, s)
            })
            if (subs?.segments.length) {
              result = { segments: subs.segments, engine: '平台字幕', language: subs.language }
              t.meta = { ...(t.meta || {}), fromSubtitle: true }
            }
          }
        }

        if (!result) {
          this.setStage(t, 'download', direct ? '连接流媒体…' : '下载音频…')
          let audioInput = t.source
          if (!direct) {
            const dl = await downloadAudio(t.source, workdir, duration, {
              signal: ctrl.signal,
              log: (s) => this.addLog(t, s),
              onProgress: (r) => this.setProgress(t, r, `下载音频 ${(r * 100).toFixed(0)}%`)
            })
            audioInput = dl.file
            t.sourceFile = dl.file
            if (dl.title && !t.title) t.title = dl.title
            this.addLog(t, `已下载到：${dl.file}`, 'info')
          }
          const wav = path.join(workdir, 'audio.wav')
          this.setStage(t, 'extract', '提取音轨…')
          await extractAudio({
            input: audioInput,
            output: wav,
            durationSec: duration,
            signal: ctrl.signal,
            onProgress: (r, msg) => this.setProgress(t, r, msg)
          })
          this.setStage(t, 'transcribe', '语音识别中…')
          const asr = await transcribe({
            audioPath: wav,
            durationSec: duration,
            signal: ctrl.signal,
            onProgress: (r, msg) => this.setProgress(t, r, msg),
            onLog: (s) => this.addLog(t, s)
          })
          result = asr
        }
      } else {
        /* ----------------------------- 本地流程 ----------------------------- */
        this.setStage(t, 'probe', '读取媒体信息…')
        const info = await probeMedia(t.source, ctrl.signal)
        duration = info.durationSec
        t.durationSec = duration
        this.addLog(
          t,
          `时长 ${Math.floor(duration / 60)} 分 ${Math.round(duration % 60)} 秒 · ${info.hasAudio ? '含音轨' : '无音轨'}${info.hasVideo ? ' · 视频' : ' · 音频'}`
        )
        if (!info.hasAudio) throw new Error('该文件没有音轨，无法转写')
        this.setProgress(t, 1, '媒体信息就绪')
        if (info.hasVideo) startPoster()

        const wav = path.join(workdir, 'audio.wav')
        this.setStage(t, 'extract', '提取音轨（16kHz 单声道）…')
        await extractAudio({
          input: t.source,
          output: wav,
          durationSec: duration,
          signal: ctrl.signal,
          onProgress: (r, msg) => this.setProgress(t, r, msg)
        })

        this.setStage(t, 'transcribe', '语音识别中…')
        const asr = await transcribe({
          audioPath: wav,
          durationSec: duration,
          signal: ctrl.signal,
          onProgress: (r, msg) => this.setProgress(t, r, msg),
          onLog: (s) => this.addLog(t, s)
        })
        result = asr
      }

      if (!result || !result.segments.length) throw new Error('未识别到任何文字内容')

      this.setStage(t, 'save', '整理文稿…')
      // 封面最多等 2 秒，拿不到就让前端画占位，不拖慢出稿
      await Promise.race([posterJob, new Promise((r) => setTimeout(r, 4000))])
      const tr: Transcript = transcriptFromTask(t, result.segments, result.engine, result.language)
      t.transcriptId = tr.id
      t.engine = result.engine || (t.meta?.fromSubtitle ? '平台字幕' : undefined)
      t.status = 'done'
      t.progress = 1
      t.message = `完成 · ${tr.words} 字`
      t.finishedAt = Date.now()
      const sec = Math.max(1, Math.round((t.finishedAt - (t.startedAt || t.finishedAt)) / 1000))
      this.addLog(t, `文稿已生成：${tr.words} 字 / ${tr.segments.length} 段`, 'info')
      this.addLog(
        t,
        `总耗时 ${sec >= 90 ? `${Math.round(sec / 60)} 分钟` : `${sec} 秒`} · 识别 ${Math.round(
          (t.durationSec || 0) / Math.max(1, sec)
        )}× 实时`,
        'info'
      )
      this.touch(t)
    } catch (e: any) {
      const canceled = ctrl.signal.aborted || e?.message === '已取消' || /aborted/i.test(e?.message || '')
      t.status = canceled ? 'canceled' : 'error'
      t.message = canceled ? '已取消' : '解析失败'
      t.error = canceled ? undefined : e?.message || String(e)
      t.finishedAt = Date.now()
      this.addLog(t, canceled ? '任务已取消' : `失败：${t.error}`, canceled ? 'warn' : 'error')
      this.touch(t)
    } finally {
      // 不管成功、失败还是取消，都不留中间音频（除非用户明确要求保留）
      if (!getSettings().keepAudio) {
        try {
          fs.rmSync(workdir, { recursive: true, force: true })
        } catch {}
      }
      this.controllers.delete(t.id)
      this.persist()
      setTimeout(() => this.pump(), 100)
    }
  }

}

export const tasks = new TaskManager()
