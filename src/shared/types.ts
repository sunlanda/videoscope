/**
 * 主进程 / 渲染进程共享的类型定义。
 * 这里是整个应用的"契约层"：IPC 参数、持久化结构、引擎接口都以此为准。
 */

export type ThemeName = 'light' | 'dark' | 'pink'

export type TaskKind = 'local' | 'online'

export type TaskStatus = 'queued' | 'running' | 'done' | 'error' | 'canceled'

/**
 * 下载画质档位。
 * audio 只取最低码率音轨（转写只需要声音，体积最小、最快）；
 * 其余档位会在有些平台直接决定可选的 format，越低越快。
 */
export type DownloadQuality = 'audio' | 'lowest' | 'medium' | 'highest'

export type TaskStage =
  | 'idle'
  | 'probe'
  | 'subtitle'
  | 'download'
  | 'extract'
  | 'transcribe'
  | 'save'

export type LogLevel = 'info' | 'warn' | 'error' | 'stage'

export interface TaskLog {
  t: number
  level: LogLevel
  text: string
}

export interface MediaTask {
  id: string
  kind: TaskKind
  /** 本地为绝对路径，线上为原始链接 */
  source: string
  title: string
  site?: string
  status: TaskStatus
  stage: TaskStage
  /** 0~1；null 表示不确定进度（走不定长动画） */
  progress: number | null
  durationSec?: number
  message?: string
  error?: string
  transcriptId?: string
  engine?: string
  /** 队列卡片海报的本地路径（缓存目录） */
  poster?: string
  /**
   * 下载/导入进本机的原始媒体文件绝对路径。
   * 在线任务里是 yt-dlp 落盘的音视频；本地任务直接指向用户选的文件。
   * 关闭「保留下载的音频」时，转写完成会被清理，路径留着方便告知用户它原本在哪。
   */
  sourceFile?: string
  logs: TaskLog[]
  createdAt: number
  startedAt?: number
  finishedAt?: number
  /** 线上视频的附加元信息 */
  meta?: TaskMeta
}

export interface TaskMeta {
  author?: string
  videoUrl?: string
  /** 视频发布时间（ISO 字符串），用于跨期问答时排时间线 */
  publishedAt?: string
  partTitle?: string
  playlistTitle?: string
  /** 直接命中平台字幕，未走 ASR */
  fromSubtitle?: boolean
  /** 平台给出的封面地址（远程 URL，拿不到时由首帧兜底） */
  thumbnail?: string
  /** 识别时使用的语言（多语自动时为检测到的语种） */
  detectedLanguage?: string
  /** 文稿来自文档导入时的原始格式，例如 PDF / Word / Markdown */
  importFormat?: string
  /** 文稿来自文档导入时的原始文件路径 */
  importedFrom?: string
}

export interface Segment {
  start: number
  end: number
  text: string
}

export interface Paragraph {
  start: number
  end: number
  text: string
}

export interface Transcript {
  id: string
  title: string
  source: string
  kind: TaskKind
  site?: string
  durationSec: number
  language?: string
  engine?: string
  text: string
  segments: Segment[]
  /** 合并短句 + 补标点后的句子，用于时间轴展示与字幕导出 */
  sentences?: Segment[]
  /** 按停顿切好的段落，带时间戳 */
  paragraphs?: Paragraph[]
  createdAt: number
  words: number
  meta?: TaskMeta
  poster?: string
}

export interface IndexMeta {
  builtAt: number
  chunks: number
  dim: number
  /** hash | openai | ollama */
  provider: string
  semantic: boolean
}

export interface Collection {
  id: string
  name: string
  description: string
  /** IP 人物 / 主题标签，用于问答时的角色设定 */
  persona?: string
  transcriptIds: string[]
  createdAt: number
  updatedAt: number
  index?: IndexMeta
}

export interface Citation {
  n: number
  transcriptId: string
  title: string
  start: number
  end: number
  text: string
  score: number
}

export interface ChatAnswer {
  answer: string
  citations: Citation[]
  mode: 'llm' | 'extractive'
  model?: string
  tookMs: number
  /** 检索到的上下文块数量 */
  retrieved: number
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
  citations?: Citation[]
  mode?: 'llm' | 'extractive'
  model?: string
}

/* ------------------------------- Settings ------------------------------- */

export interface WhisperSettings {
  /** auto | whispercpp | fasterwhisper | remote | none */
  engine: 'auto' | 'whispercpp' | 'fasterwhisper' | 'remote'
  cliPath: string
  modelPath: string
  /** 模型档位，closer to大小写规范 */
  model: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3' | 'large-v3-turbo'
  language: string
  /** 多语支持：zh 普通话 / yue 粤语 / en 英文。多于一种时交给模型自动判定 */
  languages: string[]
  /** 分段并行识别的进程数，0 = 按 CPU 自动 */
  parallel: number
  /** 贪心解码：牺牲一点准确率换 20~30% 速度 */
  fast: boolean
  /** VAD 跳过静音段：长访谈通常还能再省 10~20% */
  vad: boolean
  pythonPath: string
  threads: number
  apiBase: string
  apiKey: string
  apiModel: string
}

export interface OnlineSettings {
  ytdlpPath: string
  cookieFile: string
  cookieBrowser: '' | 'chrome' | 'safari' | 'edge' | 'firefox'
  proxy: string
  preferSubtitle: boolean
  /** 下载画质，默认 audio（最低，最快） */
  downloadQuality: DownloadQuality
  /** 抓取平台封面；失败时用视频首帧兜底 */
  fetchThumbnail: boolean
  /** 下载并发（合集批量时生效） */
  maxItems: number
  /**
   * 自定义下载目录；空字符串 = 落在临时缓存（每个任务一个子目录），
   * 转写结束后按 keepAudio 决定是否清理。
   */
  downloadDir: string
}

export interface RagSettings {
  embedProvider: 'auto' | 'hash' | 'openai' | 'ollama'
  embedBase: string
  embedKey: string
  embedModel: string
  topK: number
  chunkSize: number
  chunkOverlap: number
}

export interface LlmSettings {
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
  maxTokens: number
}

export interface AppSettings {
  theme: ThemeName
  concurrency: number
  dataDir: string
  outputDir: string
  ffmpegPath: string
  ffprobePath: string
  keepAudio: boolean
  whisper: WhisperSettings
  online: OnlineSettings
  rag: RagSettings
  llm: LlmSettings
}

/* --------------------------------- IPC ---------------------------------- */

export interface EngineProbe {
  ffmpeg: { ok: boolean; path: string; version?: string; error?: string }
  ffprobe: { ok: boolean; path: string; version?: string; error?: string }
  whispercpp: { ok: boolean; path: string; version?: string; error?: string }
  fasterwhisper: { ok: boolean; path: string; version?: string; error?: string }
  ytdlp: { ok: boolean; path: string; version?: string; error?: string }
  models: { name: string; path: string; sizeBytes: number }[]
  ollama: { ok: boolean; base: string; models?: string[]; error?: string }
}

export interface TaskCreateInput {
  kind: TaskKind
  source: string
  title?: string
  meta?: TaskMeta
}

export interface ProgressEvent {
  type: 'task:update' | 'task:log' | 'task:removed' | 'task:created'
  task?: MediaTask
  taskId?: string
  log?: TaskLog
}

export interface ExportResult {
  ok: boolean
  path?: string
  error?: string
}

/** 在线下载落盘位置：dir 为当前生效目录，defaultDir 为临时缓存目录 */
export interface DownloadDirInfo {
  dir: string
  defaultDir: string
  /** 用户是否指定了自定义目录 */
  custom: boolean
  keepAudio: boolean
}

/** 文稿库「导入文档」的单篇结果 */
export interface DocImportItem {
  id: string
  title: string
  words: number
  format: string
}

export interface DocImportResult {
  ok: boolean
  created: DocImportItem[]
  failed: { path: string; error: string }[]
}

/** 任务源文件定位结果：path 可能是"曾经存在、已被清理"的位置 */
export interface SourceFileInfo {
  path: string | null
  exists: boolean
  /** 下载/导入的所在目录，文件不在时用它打开父目录 */
  dir: string | null
}

export interface AskInput {
  collectionId: string
  question: string
  history?: ChatTurn[]
}

export interface ModelDownloadState {
  name: string
  status: 'idle' | 'downloading' | 'done' | 'error'
  received: number
  total: number
  error?: string
}

/* ------------------------------- 存储体检 ------------------------------- */

export interface StorageEntry {
  key: string
  label: string
  path: string
  bytes: number
  files: number
  /** core 缺了就跑不起来；optional 可删但会掉功能；temp 可随时清理 */
  kind: 'core' | 'optional' | 'temp'
  desc: string
}

export interface StorageDep {
  name: string
  required: boolean
  sizeLabel: string
  note: string
}

export interface StorageReport {
  dataRoot: string
  appRoot: string
  totalBytes: number
  entries: StorageEntry[]
  deps: StorageDep[]
}

export interface DeepLinkInput {
  url: string
  title?: string
  /** Chrome 插件带过来的来源标记 */
  from?: string
}

/** 按接口地址拉到的模型列表（OpenAI 兼容 /models 或 Ollama /api/tags） */
export interface ModelListResult {
  ok: boolean
  models: string[]
  error?: string
}

/** 接口连通性测试结果 */
export interface ApiTestResult {
  ok: boolean
  latencyMs?: number
  /** 成功时的简述：问答回显片段 / 向量维度 */
  detail?: string
  error?: string
}

/** preload 通过 contextBridge 暴露给渲染进程的 API */
export interface AppApi {
  platform: string
  settings: {
    get(): Promise<AppSettings>
    save(patch: Partial<AppSettings>): Promise<AppSettings>
  }
  dialog: {
    pickMedia(): Promise<string[]>
    /** 文稿库导入：只挑文档，不碰音视频 */
    pickDocs(): Promise<string[]>
    pickFile(title: string, filters: { name: string; extensions: string[] }[]): Promise<string | null>
    pickDir(): Promise<string | null>
    /** Electron 32+ 已移除 File.path，拖拽文件需要通过 webUtils 取真实路径 */
    pathForFile(file: File): string
  }
  engines: {
    probe(force?: boolean): Promise<EngineProbe>
  }
  tasks: {
    list(): Promise<MediaTask[]>
    create(inputs: TaskCreateInput[]): Promise<MediaTask[]>
    cancel(id: string): Promise<void>
    retry(id: string): Promise<void>
    remove(id: string): Promise<void>
    clearFinished(): Promise<void>
    /** 解析合辑/播放列表，返回可批量入队的条目 */
    expand(url: string): Promise<{ ok: boolean; items: TaskCreateInput[]; error?: string }>
    /** 队列卡片海报（data URL），没有则 null */
    thumb(id: string): Promise<string | null>
    /** 这个任务的源文件在哪（在线为下载落盘的音视频，本地为用户选的文件） */
    sourceFile(id: string): Promise<SourceFileInfo>
    onEvent(cb: (e: ProgressEvent) => void): () => void
  }
  /** 文稿库的文档导入（txt / md / docx / pdf …），不经过语音识别 */
  docs: {
    import(paths: string[]): Promise<DocImportResult>
  }
  transcripts: {
    list(): Promise<Transcript[]>
    get(id: string): Promise<Transcript | null>
    remove(id: string): Promise<void>
    rename(id: string, title: string): Promise<Transcript | null>
    export(id: string, format: 'md' | 'txt' | 'srt'): Promise<ExportResult>
  }
  collections: {
    list(): Promise<Collection[]>
    create(name: string, description?: string, persona?: string): Promise<Collection>
    update(id: string, patch: Partial<Collection>): Promise<Collection | null>
    remove(id: string): Promise<void>
    addItems(id: string, transcriptIds: string[]): Promise<Collection | null>
    removeItem(id: string, transcriptId: string): Promise<Collection | null>
    buildIndex(id: string): Promise<Collection>
    stats(id: string): Promise<{ chunks: number; tokens: number; semantic: boolean }>
    onProgress(cb: (p: { collectionId: string; ratio: number; message: string }) => void): () => void
  }
  chat: {
    ask(input: AskInput): Promise<ChatAnswer>
  }
  llm: {
    /** 按接口地址拉模型列表；不传则用已保存设置 */
    listModels(input?: { baseUrl?: string; apiKey?: string }): Promise<ModelListResult>
    /** 发一条最小对话，确认问答模型可用 */
    testChat(input: { baseUrl: string; apiKey: string; model: string }): Promise<ApiTestResult>
    /** embed 一个短句，确认向量模型可用 */
    testEmbed(input: { baseUrl: string; apiKey: string; model: string }): Promise<ApiTestResult>
  }
  models: {
    list(): Promise<ModelDownloadState[]>
    download(name: string): Promise<{ ok: boolean; error?: string }>
    onProgress(cb: (s: ModelDownloadState) => void): () => void
  }
  shell: {
    openPath(p: string): Promise<void>
    showItemInFolder(p: string): Promise<void>
    openExternal(url: string): Promise<void>
  }
  app: {
    info(): Promise<{ version: string; dataDir: string; electron: string; node: string }>
    /** 在线下载落盘的位置，用于设置页展示、选择与打开 */
    downloadDir(): Promise<DownloadDirInfo>
    /** 存储体检：各目录占用 + 三方依赖清单 */
    storage(): Promise<StorageReport>
    /** 清空 cache（临时音频、帧图缩略图），返回释放的字节数 */
    cleanCache(): Promise<{ ok: boolean; freed: number }>
    /** Chrome 插件等外部唤起时，主进程解析链接后广播给界面 */
    onDeepLink(cb: (input: DeepLinkInput) => void): () => void
    /** 菜单「导入视频或音频」选完文件后推送路径，直接进本地解析队列 */
    onMenuImport(cb: (paths: string[]) => void): () => void
    /** 打开内置的 VitePress 使用手册（独立窗口，离线可读） */
    openDocs(): Promise<void>
    /** 导出随包的 Chrome 插件压缩包：弹保存对话框，存完定位到文件 */
    downloadExtension(): Promise<{ ok: boolean; path?: string; error?: string; canceled?: boolean }>
    /** 打开日志文件夹（白屏 / 报错时的自救入口） */
    openLogs(): Promise<void>
    /** 诊断信息：版本、日志路径、最近日志内容 */
    diagnostics(): Promise<{ version: string; logPath: string; tail: string }>
    /** 渲染进程的错误上报，落到主进程日志文件 */
    reportError(payload: {
      level?: 'warn' | 'error'
      scope?: string
      message: string
      stack?: string
      extra?: unknown
    }): void
  }
}
