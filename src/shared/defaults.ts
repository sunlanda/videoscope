import type { AppSettings } from './types'

/** 默认配置：主进程与渲染进程共用，避免首屏出现空配置 */
export function createDefaultSettings(dataDir = ''): AppSettings {
  return {
    theme: 'light',
    concurrency: 2,
    dataDir,
    outputDir: '',
    ffmpegPath: '',
    ffprobePath: '',
    keepAudio: false,
    whisper: {
      engine: 'auto',
      cliPath: '',
      modelPath: '',
      model: 'large-v3-turbo',
      language: 'zh',
      // 默认三语（普通话 / 粤语 / 英文）自动判别，覆盖大多数访谈场景
      languages: ['zh', 'yue', 'en'],
      parallel: 0,
      fast: true,
      vad: true,
      pythonPath: '',
      threads: 0,
      apiBase: 'https://api.openai.com/v1',
      apiKey: '',
      apiModel: 'whisper-1'
    },
    online: {
      ytdlpPath: '',
      cookieFile: '',
      cookieBrowser: '',
      proxy: '',
      preferSubtitle: true,
      // 默认最低画质：只取音轨，体积最小、下载最快
      downloadQuality: 'audio',
      fetchThumbnail: true,
      maxItems: 30,
      // 留空 = 下到临时缓存，转写完成后按 keepAudio 清理
      downloadDir: ''
    },
    rag: {
      embedProvider: 'auto',
      embedBase: 'http://127.0.0.1:11434/v1',
      embedKey: '',
      embedModel: 'bge-m3',
      topK: 8,
      chunkSize: 320,
      chunkOverlap: 80
    },
    llm: {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4o-mini',
      temperature: 0.2,
      maxTokens: 1200
    }
  }
}
