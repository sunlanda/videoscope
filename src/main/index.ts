import { app, BrowserWindow, dialog, ipcMain, nativeImage, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { setupUserDataDir } from './migrate'

// 必须在任何模块读取 userData 之前完成目录迁移（改名导致的老数据保留）
setupUserDataDir()
import type { EngineProbe, ModelDownloadState, ProgressEvent } from '@shared/types'
import { getSettings, saveSettings } from './settings'
import { cleanCache, dirs, setDataRoot, storageStats } from './storage'
import { checkFfmpeg, checkFfprobe, MEDIA_EXT } from './media'
import { checkFasterWhisper, checkWhisperCpp, listModels } from './whisper'
import { downloadDirInfo, expandUrl, ytdlpStatus, workdirFor } from './online'
import { DOC_EXTS, importDocuments } from './docimport'
import { listModels as listApiModels, probeOllama, testChat, testEmbed } from './llm'
import { tasks } from './tasks'
import { exportTranscript, getTranscript, listTranscripts, removeTranscript, saveTranscript } from './transcripts'
import {
  addItems,
  createCollection,
  listCollections,
  removeCollection,
  removeItem,
  updateCollection
} from './collections'
import { ask, buildIndex, collectionStats } from './rag'
import { downloadModel, listModelStates, onModelProgress } from './models'
import { clearPosterCache, makePoster, posterDataUrl } from './poster'
import { parseDeepLink } from './deeplink'
import { buildAppMenu } from './menu'
import { openDocsWindow, registerDocsProtocol } from './docs'
import { errorOf, info, initLogging, log, logFilePath, openLogDir, tail } from './logger'
import { installAppGuards, installWindowGuards } from './window-guard'

let win: BrowserWindow | null = null

/** 启动前就收到的深链（Chrome 插件唤起），等窗口好了再处理 */
let pendingLink: string | null = null

const PROTOCOL = 'videoscope'

/** Finder / Dock / 窗口 / 应用内品牌区共用同一份 logo */
const APP_ICON = nativeImage.createFromPath(path.join(__dirname, '../../resources/icon.png'))

/** 随包分发的 Chrome 插件压缩包（由 scripts/build-extension.cjs 生成） */
function extensionZipPath(): string | null {
  const p = app.isPackaged
    ? path.join(process.resourcesPath, 'extension', 'videoscope-extension.zip')
    : path.join(app.getAppPath(), 'resources', 'videoscope-extension.zip')
  return fs.existsSync(p) ? p : null
}

function handleDeepLink(raw: string): void {
  const input = parseDeepLink(raw)
  if (!input) return
  if (!win) {
    pendingLink = raw
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  tasks.create([
    {
      kind: 'online',
      source: input.url,
      title: input.title,
      meta: { videoUrl: input.url }
    }
  ])
  win.webContents.send('app:deepLink', input)
}

function registerProtocol(): void {
  try {
    if (process.defaultApp) {
      // 开发模式下 electron 可执行文件需要带上项目路径
      if (process.argv.length >= 2) {
        app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])])
      }
    } else {
      app.setAsDefaultProtocolClient(PROTOCOL)
    }
  } catch {}
}

// macOS 的深链在 app ready 之前就可能到达
app.on('open-url', (e, url) => {
  e.preventDefault()
  handleDeepLink(url)
})

/** 主进程里任何没被 catch 的异常都写进日志，避免「悄无声息地白屏」 */
process.on('uncaughtException', (err) => {
  errorOf('main', '未捕获异常', err)
})
process.on('unhandledRejection', (reason) => {
  errorOf('main', '未处理的 Promise 拒绝', reason)
})

function send(channel: string, payload: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1380,
    height: 900,
    minWidth: 1080,
    minHeight: 720,
    show: false,
    backgroundColor: '#f5f6f8',
    title: 'VideoScope',
    ...(APP_ICON.isEmpty() ? {} : { icon: APP_ICON }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.once('ready-to-show', () => win?.show())

  // 白屏 / 崩溃 / 加载失败的最后一道防线，事件全部落盘
  installWindowGuards(win)

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl && !app.isPackaged) {
    void win.loadURL(devUrl)
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

/* ------------------------------ 引擎探测缓存 ------------------------------ */

let probeCache: { at: number; data: EngineProbe } | null = null

async function runProbe(force = false): Promise<EngineProbe> {
  if (!force && probeCache && Date.now() - probeCache.at < 15_000) return probeCache.data
  const [ffmpeg, ffprobe, whispercpp, fasterwhisper, ytdlp, ollama] = await Promise.all([
    checkFfmpeg(),
    checkFfprobe(),
    checkWhisperCpp(),
    checkFasterWhisper(),
    ytdlpStatus(),
    probeOllama()
  ])
  const data: EngineProbe = {
    ffmpeg,
    ffprobe,
    whispercpp,
    fasterwhisper,
    ytdlp,
    ollama,
    models: await listModels()
  }
  probeCache = { at: Date.now(), data }
  return data
}

/* --------------------------------- IPC --------------------------------- */

function registerIpc(): void {
  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:save', (_e, patch) => {
    const next = saveSettings(patch)
    if (next.dataDir) setDataRoot(next.dataDir)
    probeCache = null
    return next
  })

  ipcMain.handle('dialog:pickMedia', async () => {
    const r = await dialog.showOpenDialog({
      title: '选择视频 / 音频文件（可多选）',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '音视频文件', extensions: MEDIA_EXT.map((e) => e.replace('.', '')) },
        { name: '全部文件', extensions: ['*'] }
      ]
    })
    return r.canceled ? [] : r.filePaths
  })

  ipcMain.handle('dialog:pickDocs', async () => {
    const r = await dialog.showOpenDialog({
      title: '导入文档到文稿库（可多选）',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '文档', extensions: DOC_EXTS.map((e) => e.replace('.', '')) },
        { name: '文本类', extensions: ['txt', 'md', 'srt', 'vtt', 'html'] },
        { name: '全部文件', extensions: ['*'] }
      ]
    })
    return r.canceled ? [] : r.filePaths
  })

  ipcMain.handle('dialog:pickFile', async (_e, title: string, filters) => {
    const r = await dialog.showOpenDialog({
      title,
      properties: ['openFile'],
      filters: filters?.length ? filters : [{ name: '全部文件', extensions: ['*'] }]
    })
    return r.canceled ? null : r.filePaths[0]
  })

  ipcMain.handle('dialog:pickDir', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  })

  ipcMain.handle('engines:probe', (_e, force?: boolean) => runProbe(!!force))

  ipcMain.handle('tasks:list', () => tasks.list())
  ipcMain.handle('tasks:create', (_e, inputs) => tasks.create(inputs))
  ipcMain.handle('tasks:cancel', (_e, id: string) => tasks.cancel(id))
  ipcMain.handle('tasks:retry', (_e, id: string) => tasks.retry(id))
  ipcMain.handle('tasks:remove', (_e, id: string) => tasks.remove(id))
  ipcMain.handle('tasks:clearFinished', () => tasks.clearFinished())
  ipcMain.handle('tasks:sourceFile', (_e, id: string) => tasks.sourceFile(id))
  ipcMain.handle('tasks:expand', (_e, url: string) => expandUrl(url))
  ipcMain.handle('tasks:thumb', async (_e, id: string) => {
    const hit = posterDataUrl(id)
    if (hit) return hit
    const t = tasks.get(id)
    if (!t) return null
    try {
      const p = await makePoster({
        taskId: id,
        kind: t.kind,
        source: t.source,
        durationSec: t.durationSec,
        thumbUrl: t.meta?.thumbnail,
        workdir: workdirFor(id),
        onLog: () => {}
      })
      if (p) tasks.setPoster(id, p)
    } catch {}
    clearPosterCache()
    return posterDataUrl(id)
  })

  ipcMain.handle('transcripts:list', () => listTranscripts())
  ipcMain.handle('transcripts:get', (_e, id: string) => getTranscript(id))
  ipcMain.handle('transcripts:remove', (_e, id: string) => removeTranscript(id))
  ipcMain.handle('docs:import', (_e, paths: string[]) => importDocuments(paths))
  ipcMain.handle('transcripts:rename', (_e, id: string, title: string) => {
    const t = getTranscript(id)
    if (!t) return null
    t.title = title.slice(0, 160)
    return saveTranscript(t)
  })
  ipcMain.handle('transcripts:export', (_e, id: string, format: 'md' | 'txt' | 'srt') => exportTranscript(id, format))

  ipcMain.handle('collections:list', () => listCollections())
  ipcMain.handle('collections:create', (_e, name: string, description?: string, persona?: string) =>
    createCollection(name, description, persona)
  )
  ipcMain.handle('collections:update', (_e, id: string, patch) => updateCollection(id, patch))
  ipcMain.handle('collections:remove', (_e, id: string) => removeCollection(id))
  ipcMain.handle('collections:addItems', (_e, id: string, tids: string[]) => addItems(id, tids))
  ipcMain.handle('collections:removeItem', (_e, id: string, tid: string) => removeItem(id, tid))
  ipcMain.handle('collections:stats', (_e, id: string) => collectionStats(id))
  ipcMain.handle('collections:buildIndex', async (_e, id: string) => {
    return buildIndex(id, (ratio, message) => send('index:progress', { collectionId: id, ratio, message }))
  })

  ipcMain.handle('chat:ask', (_e, input) => ask(input))

  ipcMain.handle('llm:listModels', (_e, input?: { baseUrl?: string; apiKey?: string }) => listApiModels(input))
  ipcMain.handle('llm:testChat', (_e, input: { baseUrl: string; apiKey: string; model: string }) => testChat(input))
  ipcMain.handle('llm:testEmbed', (_e, input: { baseUrl: string; apiKey: string; model: string }) => testEmbed(input))

  ipcMain.handle('models:list', () => listModelStates())
  ipcMain.handle('models:download', (_e, name: string) => downloadModel(name))

  ipcMain.handle('shell:openPath', async (_e, p: string) => {
    if (p) await shell.openPath(p)
  })
  ipcMain.handle('shell:showItemInFolder', (_e, p: string) => {
    if (p) shell.showItemInFolder(p)
  })
  ipcMain.handle('shell:openExternal', async (_e, url: string) => {
    if (/^https?:/i.test(url)) await shell.openExternal(url)
  })

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    dataDir: dirs().root,
    electron: process.versions.electron,
    node: process.versions.node
  }))
  ipcMain.handle('app:storage', () => storageStats())
  ipcMain.handle('app:downloadDir', () => {
    const info = downloadDirInfo()
    return { ...info, keepAudio: !!getSettings().keepAudio }
  })
  ipcMain.handle('app:openDocs', () => openDocsWindow(APP_ICON))

  /** 侧栏「浏览器插件」：把随包的扩展 zip 另存出来，并定位到文件，用户直接解压即可 */
  ipcMain.handle('app:downloadExtension', async () => {
    const src = extensionZipPath()
    if (!src) {
      return { ok: false, error: '安装包里没有找到插件压缩包，请重新安装应用' }
    }
    const parent = win && !win.isDestroyed() ? win : null
    const name = `VideoScope-Extension-${app.getVersion()}.zip`
    const opts = {
      title: '保存 Chrome 插件',
      defaultPath: path.join(app.getPath('downloads'), name),
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }]
    }
    const r = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return { ok: false, canceled: true }
    try {
      fs.copyFileSync(src, r.filePath)
      shell.showItemInFolder(r.filePath)
      info('extension', '插件包已导出', r.filePath)
      return { ok: true, path: r.filePath }
    } catch (e) {
      errorOf('extension', '插件包导出失败', e)
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })
  ipcMain.handle('app:cleanCache', () => {
    const r = cleanCache()
    clearPosterCache()
    return r
  })

  /* ------------------------- 错误上报与诊断 ------------------------- */

  /** 渲染进程的 ErrorBoundary / window.onerror / 未处理 Promise 都汇总到这里 */
  ipcMain.handle(
    'log:report',
    (
      _e,
      payload: { level?: 'warn' | 'error'; scope?: string; message: string; stack?: string; extra?: unknown }
    ) => {
      log(
        payload.level === 'warn' ? 'WARN' : 'ERROR',
        `renderer:${payload.scope || 'ui'}`,
        payload.message,
        { stack: payload.stack, extra: payload.extra }
      )
    }
  )
  ipcMain.handle('app:openLogs', () => openLogDir())
  ipcMain.handle('app:diagnostics', () => ({
    version: app.getVersion(),
    logPath: logFilePath(),
    tail: tail(200)
  }))
}

/* -------------------------------- 启动 -------------------------------- */

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    const link = argv.find((a) => a.startsWith(`${PROTOCOL}://`))
    if (link) handleDeepLink(link)
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    initLogging()
    installAppGuards()
    app.setName('VideoScope')
    // macOS 的 Dock 图标默认取 bundle icon；这里再显式指定一次，确保与窗口/应用内一致
    if (process.platform === 'darwin' && !APP_ICON.isEmpty()) app.dock?.setIcon(APP_ICON)
    registerProtocol()
    registerDocsProtocol()
    getSettings()
    dirs()
    registerIpc()
    tasks.setEmitter((e: ProgressEvent) => send('tasks:event', e))
    onModelProgress((s: ModelDownloadState) => send('models:progress', s))
    createWindow()
    buildAppMenu(() => win, () => openDocsWindow(APP_ICON))

    // Windows / Linux 冷启动时，深链在 argv 里
    const cold = process.argv.find((a) => a.startsWith(`${PROTOCOL}://`)) || pendingLink
    if (cold) {
      pendingLink = null
      win?.webContents.once('did-finish-load', () => handleDeepLink(cold))
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  }).catch((err) => {
    errorOf('main', '启动失败', err)
    dialog.showErrorBox(
      'VideoScope 启动失败',
      `应用没能完成初始化：\n${err instanceof Error ? err.message : String(err)}\n\n诊断日志：${logFilePath()}`
    )
    app.quit()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
