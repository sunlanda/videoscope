import type {
  AppApi,
  AppSettings,
  ChatAnswer,
  Collection,
  EngineProbe,
  MediaTask,
  ModelDownloadState,
  ProgressEvent,
  TaskCreateInput,
  Transcript
} from '@shared/types'
import { createDefaultSettings } from '@shared/defaults'
import { baseName } from './utils'

/**
 * 浏览器预览模式（没有 Electron 主进程时启用）：
 * 用一套内置示例数据把交互跑起来，方便调 UI / 截图，不影响真实桌面端逻辑。
 */

const seg = (pairs: [number, string][], step = 4) =>
  pairs.map(([start, text], i) => ({
    start,
    end: pairs[i + 1]?.[0] ?? start + step,
    text
  }))

const demoTranscripts: Transcript[] = [
  {
    id: 'tr_demo1',
    title: '2025 年度复盘：居民资产负债表与房地产（示例）',
    source: 'https://www.bilibili.com/video/BV1demo2025',
    kind: 'online',
    site: 'B站',
    durationSec: 4820,
    language: 'zh',
    engine: '平台字幕',
    createdAt: Date.now() - 86400000 * 12,
    words: 14200,
    meta: { author: '行知宏观（示例）', publishedAt: '2025-06-18', videoUrl: 'https://www.bilibili.com/video/BV1demo2025' },
    text: '今天我们把居民部门的资产负债表拆开看……',
    segments: seg([
      [0, '今天我们把居民部门的资产负债表拆开看，很多问题就清楚了。'],
      [42, '房子在中国家庭资产里的占比，过去是七成以上，现在仍然偏高。'],
      [186, '关于个人房产投资的建议，我的看法是：先看现金流，再看租售比，最后才看涨跌。'],
      [402, '如果你的月供占家庭可支配收入超过四成，那你买的不是资产，是负债。'],
      [968, '一线城市核心地段的小户型，流动性还在，但溢价空间已经被透支了。'],
      [1520, '三四线的房子，未来更像消费品，不要再当成投资品。'],
      [2140, '租金回报率如果只有一点五个点，而贷款利率是三点五，这个杠杆是负的。'],
      [2800, '所以 2025 年我的建议是：降杠杆、留现金、别急着抄底。'],
      [3260, '等收入的预期稳住了，资产价格才有真正的底。']
    ])
  },
  {
    id: 'tr_demo2',
    title: '2026 国家趋势：人口、利率与资产重定价（示例）',
    source: 'https://www.bilibili.com/video/BV1demo2026',
    kind: 'online',
    site: 'B站',
    durationSec: 5640,
    language: 'zh',
    engine: 'whisper.cpp',
    createdAt: Date.now() - 86400000 * 2,
    words: 16800,
    meta: { author: '行知宏观（示例）', publishedAt: '2026-03-05', videoUrl: 'https://www.bilibili.com/video/BV1demo2026' },
    text: '今年最重要的一条主线，是利率下行和人口结构同时发生……',
    segments: seg([
      [0, '今年最重要的一条主线，是利率下行和人口结构同时发生。'],
      [120, '利率往下走，不代表资产价格一定往上走，中间还隔着收入预期。'],
      [480, '年轻人买房的策略，今年要改一改：不要一步到位。'],
      [760, '先租后买，先小后大，把置换周期当成常态，而不是失败。'],
      [1240, '首付比例降了，但你真正的成本是未来三十年的现金流折现。'],
      [1880, '如果工作在一线城市、老家在三四线，我建议不要在老家先买一套"占位"。'],
      [2460, '人口流出的城市，房产的金融属性会持续衰减，这是不可逆的。'],
      [3120, '未来三年，核心城市的租赁住房供给会明显增加，租售比会慢慢修复。'],
      [3980, '所以策略上：把买房当成消费决策 + 现金流管理，而不是赌价格。']
    ])
  },
  {
    id: 'tr_demo3',
    title: '访谈：低利率时代普通人怎么配置资产（示例）',
    source: '/Users/demo/低利率时代访谈.mp3',
    kind: 'local',
    durationSec: 2710,
    language: 'zh',
    engine: 'whisper.cpp',
    createdAt: Date.now() - 86400000 * 5,
    words: 8200,
    meta: { author: '行知宏观（示例）' },
    text: '低利率环境下，现金不再是垃圾，而是期权……',
    segments: seg([
      [0, '低利率环境下，现金不再是垃圾，而是期权。'],
      [210, '你手里的现金，是在等一个更好的价格，这个期权是有价值的。'],
      [520, '但现金的比例不宜超过家庭净资产的三成，否则长期会被通胀吃掉。'],
      [980, '房产、权益、现金，这三者的比例应该跟着你的收入稳定性走。'],
      [1600, '收入越不稳定，现金比例越高，这是普通人唯一能做的风控。'],
      [2200, '别把所有的钱都锁在不能产生现金流的东西上。']
    ])
  }
]

// 演示文稿的正文由片段拼出来，保证「整理稿 / 逐句」两种视图内容一致
for (const t of demoTranscripts) {
  const paras: { start: number; end: number; text: string }[] = []
  for (let i = 0; i < t.segments.length; i += 3) {
    const group = t.segments.slice(i, i + 3)
    paras.push({
      start: group[0].start,
      end: group[group.length - 1].end,
      text: group.map((s) => s.text).join('')
    })
  }
  t.paragraphs = paras
  t.sentences = t.segments
  t.text = paras.map((p) => p.text).join('\n\n')
}

const demoCollection: Collection = {
  id: 'col_demo',
  name: '行知宏观 · IP 集（示例）',
  description: '把同一 IP 的多年内容放进一个集合，跨期合并问答。',
  persona: '行知宏观，宏观研究员，长期跟踪居民资产负债表、房地产与利率',
  transcriptIds: ['tr_demo1', 'tr_demo2', 'tr_demo3'],
  createdAt: Date.now() - 86400000 * 10,
  updatedAt: Date.now() - 86400000,
  index: { builtAt: Date.now() - 3600_000, chunks: 86, dim: 1024, provider: 'ollama', semantic: true }
}

const demoTasks: MediaTask[] = [
  {
    id: 't_demo_running',
    kind: 'local',
    source: '/Users/demo/2026 年中策略会 完整版.mp4',
    title: '2026 年中策略会 完整版',
    status: 'running',
    stage: 'transcribe',
    progress: 0.58,
    durationSec: 4210,
    message: 'Whisper 识别中 58%',
    sourceFile: '/Users/demo/2026 年中策略会 完整版.mp4',
    createdAt: Date.now() - 240_000,
    startedAt: Date.now() - 200_000,
    logs: [
      { t: Date.now() - 200_000, level: 'stage', text: '读取媒体信息…' },
      { t: Date.now() - 198_000, level: 'info', text: '时长 70 分 10 秒 · 含音轨 · 视频' },
      { t: Date.now() - 195_000, level: 'stage', text: '提取音轨（16kHz 单声道）…' },
      { t: Date.now() - 176_000, level: 'info', text: '音频解码 100%' },
      { t: Date.now() - 174_000, level: 'stage', text: '语音识别中…' },
      { t: Date.now() - 172_000, level: 'info', text: '引擎 whisper.cpp · 模型 ggml-small.bin' },
      { t: Date.now() - 60_000, level: 'info', text: 'Whisper 识别中 32%' },
      { t: Date.now() - 8_000, level: 'info', text: 'Whisper 识别中 58%' }
    ]
  },
  {
    id: 't_demo_queued',
    kind: 'online',
    source: 'https://www.bilibili.com/video/BV1demo2026',
    title: '2026 国家趋势：人口、利率与资产重定价',
    site: 'B站',
    status: 'queued',
    stage: 'idle',
    progress: 0,
    message: '排队中',
    createdAt: Date.now() - 60_000,
    logs: [{ t: Date.now() - 60_000, level: 'info', text: '加入队列：https://www.bilibili.com/video/BV1demo2026' }]
  },
  {
    id: 't_demo_done',
    kind: 'local',
    source: '/Users/demo/低利率时代访谈.mp3',
    title: '低利率时代访谈',
    status: 'done',
    stage: 'save',
    progress: 1,
    durationSec: 2710,
    message: '完成 · 8200 字',
    sourceFile: '/Users/demo/cache/tasks/t_demo_done/audio.mp3',
    transcriptId: 'tr_demo3',
    engine: 'whisper.cpp',
    createdAt: Date.now() - 3600_000 * 7,
    startedAt: Date.now() - 3600_000 * 7,
    finishedAt: Date.now() - 3600_000 * 6,
    logs: [{ t: Date.now() - 3600_000 * 6, level: 'info', text: '文稿已生成：8200 字 / 42 段' }]
  }
]

const engineProbe: EngineProbe = {
  ffmpeg: { ok: true, path: '/opt/homebrew/bin/ffmpeg', version: 'ffmpeg version 7.1' },
  ffprobe: { ok: true, path: '/opt/homebrew/bin/ffprobe', version: 'ffprobe version 7.1' },
  whispercpp: { ok: true, path: '/opt/homebrew/bin/whisper-cli', version: 'whisper-cli (v1.7.4)' },
  fasterwhisper: { ok: false, path: '/usr/bin/python3', error: '未安装 faster-whisper（pip install faster-whisper）' },
  ytdlp: { ok: true, path: '/opt/homebrew/bin/yt-dlp', version: '2026.10.31' },
  ollama: { ok: true, base: 'http://127.0.0.1:11434', models: ['qwen2.5:7b', 'bge-m3'] },
  models: [
    { name: 'small', path: '/data/models/ggml-small.bin', sizeBytes: 466 * 1024 * 1024 },
    { name: 'large-v3-turbo', path: '/data/models/ggml-large-v3-turbo.bin', sizeBytes: 1.6 * 1024 * 1024 * 1024 }
  ]
}

const answer: ChatAnswer = {
  answer:
    '结论：从 2025 到 2026，他的口径从「降杠杆、别抄底」转向「先租后买、先小后大」，但底层逻辑没变——房子首先是现金流问题，其次才是价格问题。\n\n' +
    '1. 2025 年：强调先看现金流与租售比，月供超过家庭可支配收入四成即视为负债；建议降杠杆、留现金、不要急着抄底。[1]\n' +
    '2. 2026 年：明确年轻人「不要一步到位」，把先租后买、先小后大视为常态，并提醒不要在人口流出的老家先买一套占位。[2]\n' +
    '3. 两期一致的判断：人口流出城市的房产金融属性会持续衰减，租售比只有 1.5% 而贷款利率 3.5% 时，杠杆是负的。[1][2]',
  citations: [
    {
      n: 1,
      transcriptId: 'tr_demo1',
      title: '2025 年度复盘：居民资产负债表与房地产（示例）',
      start: 186,
      end: 402,
      text: '关于个人房产投资的建议，我的看法是：先看现金流，再看租售比，最后才看涨跌……',
      score: 0.91
    },
    {
      n: 2,
      transcriptId: 'tr_demo2',
      title: '2026 国家趋势：人口、利率与资产重定价（示例）',
      start: 480,
      end: 760,
      text: '年轻人买房的策略，今年要改一改：不要一步到位。先租后买，先小后大……',
      score: 0.88
    }
  ],
  mode: 'llm',
  model: 'qwen2.5:7b',
  tookMs: 2400,
  retrieved: 6
}

export function createMockApi(): AppApi {
  const settings: AppSettings = {
    ...createDefaultSettings('/Users/demo/VideoScope'),
    theme: (localStorage.getItem('vs-theme') as AppSettings['theme']) || 'light'
  }
  settings.llm = { ...settings.llm, baseUrl: 'http://127.0.0.1:11434/v1', apiKey: 'demo', model: 'qwen2.5:7b' }
  settings.rag = { ...settings.rag, embedProvider: 'ollama' }
  const tasks = [...demoTasks]
  const taskListeners = new Set<(e: ProgressEvent) => void>()
  const indexListeners = new Set<(p: { collectionId: string; ratio: number; message: string }) => void>()
  const modelListeners = new Set<(s: ModelDownloadState) => void>()

  const emit = (e: ProgressEvent) => taskListeners.forEach((f) => f(e))

  // 模拟进度推进，让界面"活"起来
  setInterval(() => {
    const t = tasks.find((x) => x.status === 'running')
    if (!t) return
    t.progress = Math.min(1, (t.progress || 0) + 0.004)
    const pct = Math.round(t.progress * 100)
    t.message = t.stage === 'transcribe' ? `Whisper 识别中 ${pct}%` : `处理中 ${pct}%`
    emit({ type: 'task:update', task: { ...t, logs: [] } })
    if (pct % 5 === 0) {
      const log = { t: Date.now(), level: 'info' as const, text: t.message }
      t.logs.push(log)
      emit({ type: 'task:log', taskId: t.id, log })
    }
    if (t.progress >= 1) {
      t.status = 'done'
      t.finishedAt = Date.now()
      t.message = '完成 · 12400 字'
      t.transcriptId = 'tr_demo1'
      emit({ type: 'task:update', task: { ...t, logs: [] } })
    }
  }, 900)

  return {
    platform: 'web',
    settings: {
      get: async () => settings,
      save: async (patch) => Object.assign(settings, patch)
    },
    dialog: {
      pickMedia: async () => [],
      pickDocs: async () => [],
      pickFile: async () => null,
      pickDir: async () => null,
      pathForFile: (f: File) => (f as unknown as { path?: string })?.path || f.name
    },
    docs: {
      import: async (paths: string[]) => ({
        ok: false,
        created: [],
        failed: paths.map((p) => ({ path: p, error: '浏览器预览模式不支持文档导入' }))
      })
    },
    engines: { probe: async () => engineProbe },
    tasks: {
      list: async () => tasks.map((t) => ({ ...t })),
      create: async (inputs: TaskCreateInput[]) => {
        const created = inputs.map((input, i) => {
          const t: MediaTask = {
            id: `t_mock_${Date.now()}_${i}`,
            kind: input.kind,
            source: input.source,
            title: input.title || baseName(input.source),
            status: 'queued',
            stage: 'idle',
            progress: 0,
            message: '排队中',
            createdAt: Date.now(),
            logs: [{ t: Date.now(), level: 'info', text: `加入队列：${baseName(input.source)}` }]
          }
          tasks.unshift(t)
          emit({ type: 'task:created', task: t })
          return t
        })
        // 演示：1.2 秒后排队任务自动开跑
        setTimeout(() => {
          const next = tasks.find((t) => t.status === 'queued')
          if (next) {
            next.status = 'running'
            next.stage = 'transcribe'
            next.progress = 0.05
            next.message = '语音识别中…'
            emit({ type: 'task:update', task: { ...next, logs: [] } })
          }
        }, 1200)
        return created
      },
      cancel: async (id) => {
        const t = tasks.find((x) => x.id === id)
        if (t) {
          t.status = 'canceled'
          t.message = '已取消'
          emit({ type: 'task:update', task: { ...t, logs: [] } })
        }
      },
      retry: async (id) => {
        const t = tasks.find((x) => x.id === id)
        if (t) {
          t.status = 'running'
          t.progress = 0.1
          t.message = '语音识别中…'
          emit({ type: 'task:update', task: { ...t, logs: [] } })
        }
      },
      remove: async (id) => {
        const i = tasks.findIndex((x) => x.id === id)
        if (i >= 0) tasks.splice(i, 1)
        emit({ type: 'task:removed', taskId: id })
      },
      clearFinished: async () => {},
      thumb: async () => null,
      sourceFile: async () => ({ path: null, exists: false, dir: null }),
      expand: async (url) => ({
        ok: true,
        items: Array.from({ length: 4 }).map((_, i) => ({
          kind: 'online' as const,
          source: url,
          title: `合辑第 ${i + 1} 集 · 示例标题`,
          meta: { playlistTitle: '示例合辑' }
        }))
      }),
      onEvent: (cb) => {
        taskListeners.add(cb)
        return () => taskListeners.delete(cb)
      }
    },
    transcripts: {
      list: async () => [...demoTranscripts],
      get: async (id) => demoTranscripts.find((t) => t.id === id) || null,
      remove: async () => {},
      rename: async (id, title) => {
        const t = demoTranscripts.find((x) => x.id === id)
        if (t) t.title = title
        return t || null
      },
      export: async () => ({ ok: true, path: '/Users/demo/VideoScope/exports/示例.md' })
    },
    collections: {
      list: async () => [demoCollection],
      create: async (name, description, persona) => ({
        id: `col_${Date.now()}`,
        name,
        description: description || '',
        persona: persona || '',
        transcriptIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now()
      }),
      update: async (id, patch) => Object.assign(demoCollection, patch),
      remove: async () => {},
      addItems: async (id, tids) => {
        demoCollection.transcriptIds = [...new Set([...demoCollection.transcriptIds, ...tids])]
        return demoCollection
      },
      removeItem: async (id, tid) => {
        demoCollection.transcriptIds = demoCollection.transcriptIds.filter((t) => t !== tid)
        return demoCollection
      },
      buildIndex: async (id) => {
        for (let i = 0; i <= 10; i++) {
          indexListeners.forEach((f) => f({ collectionId: id, ratio: i / 10, message: i < 10 ? `写入向量 ${i * 8}/86` : '索引完成' }))
          await new Promise((r) => setTimeout(r, 120))
        }
        return demoCollection
      },
      stats: async () => ({ chunks: 86, tokens: 42000, semantic: true }),
      onProgress: (cb) => {
        indexListeners.add(cb)
        return () => indexListeners.delete(cb)
      }
    },
    chat: {
      ask: async () => {
        await new Promise((r) => setTimeout(r, 1400))
        return answer
      }
    },
    llm: {
      listModels: async () => ({
        ok: true,
        models: ['gpt-4o-mini', 'qwen2.5:7b', 'bge-m3', 'nomic-embed-text']
      }),
      testChat: async () => ({ ok: true, latencyMs: 420, detail: '可用' }),
      testEmbed: async () => ({ ok: true, latencyMs: 180, detail: '向量维度 1024' })
    },
    models: {
      list: async () => [
        { name: 'small', status: 'done', received: 466 * 1024 * 1024, total: 466 * 1024 * 1024 },
        { name: 'large-v3-turbo', status: 'done', received: 1.6e9, total: 1.6e9 },
        ...['tiny', 'base', 'medium', 'large-v3'].map((n) => ({
          name: n,
          status: 'idle' as const,
          received: 0,
          total: 0
        }))
      ],
      download: async () => ({ ok: true }),
      onProgress: (cb) => {
        modelListeners.add(cb)
        return () => modelListeners.delete(cb)
      }
    },
    shell: {
      openPath: async () => {},
      showItemInFolder: async () => {},
      openExternal: async () => {}
    },
    app: {
      info: async () => ({
        version: '1.0.5',
        dataDir: '/Users/demo/VideoScope',
        electron: 'web',
        node: 'web'
      }),
      storage: async () => ({
        dataRoot: '/Users/demo/VideoScope',
        appRoot: '/Users/demo/Library/Application Support/video-analysis',
        totalBytes: 1.86 * 1024 ** 3,
        entries: [
          {
            key: 'models',
            label: 'Whisper 模型',
            path: '/Users/demo/VideoScope/models',
            bytes: 1.6 * 1024 ** 3,
            files: 2,
            kind: 'core' as const,
            desc: '识别必需，至少留 1 个。large-v3-turbo 约 1.6 GB'
          },
          {
            key: 'transcripts',
            label: '文稿',
            path: '/Users/demo/VideoScope/transcripts',
            bytes: 62 * 1024,
            files: 12,
            kind: 'core' as const,
            desc: '转写结果，纯 JSON'
          },
          {
            key: 'cacheTasks',
            label: '临时音频',
            path: '/Users/demo/Library/Application Support/video-analysis/cache/tasks',
            bytes: 257 * 1024 ** 2,
            files: 3,
            kind: 'temp' as const,
            desc: '转写用的 wav，任务结束自动清理；异常退出会残留'
          }
        ],
        deps: [
          { name: 'ffmpeg / ffprobe', required: true, sizeLabel: '约 80–200 MB', note: '抽音轨、切段、取首帧' },
          { name: 'whisper.cpp', required: true, sizeLabel: '约 6–30 MB', note: '本地语音识别引擎' },
          { name: 'Whisper 模型', required: true, sizeLabel: '75 MB – 3.1 GB', note: '至少要有一个' },
          { name: 'yt-dlp', required: false, sizeLabel: '约 3 MB', note: '在线视频解析' }
        ]
      }),
      cleanCache: async () => ({ ok: true, freed: 257 * 1024 ** 2 }),
      downloadDir: async () => ({
        dir: '/Users/demo/Library/Application Support/video-analysis/cache/tasks',
        defaultDir: '/Users/demo/Library/Application Support/video-analysis/cache/tasks',
        custom: false,
        keepAudio: false
      }),
      onDeepLink: () => () => {},
      onMenuImport: () => () => {},
      openDocs: async () => {},
      downloadExtension: async () => ({ ok: false, error: '浏览器预览模式不支持导出插件' }),
      openLogs: async () => {},
      diagnostics: async () => ({ version: '1.0.3', logPath: '（浏览器预览无日志）', tail: '' }),
      reportError: () => {}
    }
  }
}
