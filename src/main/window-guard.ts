import { app, BrowserWindow, dialog } from 'electron'
import { error, errorOf, info, logFilePath, openLogDir, warn } from './logger'

/**
 * 白屏兜底。
 *
 * 症状：窗口还在、菜单能点，但内容区一片空白。常见成因有三类：
 *   1. 渲染进程崩了（内存不足 / 原生模块 / Chromium bug）—— 需要重载
 *   2. GPU 进程崩了，合成器没恢复 —— 重载或关掉硬件加速
 *   3. 渲染层 JS 抛未捕获异常，React 把整棵树卸载了 —— 需要 ErrorBoundary
 *
 * 1、2 在这里处理（自动重载 + 连续失败给出口），3 在渲染进程的 ErrorBoundary 里处理。
 * 所有事件都会写进日志文件，方便事后定位。
 */

const CRASH_WINDOW_MS = 3 * 60 * 1000
const MAX_AUTO_RELOADS = 3

let rendererCrashes: number[] = []
let gpuCrashes: number[] = []
let dialogOpen = false

function recent(list: number[], now: number): number[] {
  return list.filter((t) => now - t < CRASH_WINDOW_MS)
}

/** 连续失败时给用户一个明确的出口，而不是继续自动重载 */
async function showRecoveryDialog(win: BrowserWindow, title: string, detail: string): Promise<void> {
  if (dialogOpen || win.isDestroyed()) return
  dialogOpen = true
  try {
    const { response } = await dialog.showMessageBox(win, {
      type: 'error',
      title: 'VideoScope',
      message: title,
      detail: `${detail}\n\n诊断日志：${logFilePath()}\n把日志文件夹发给开发者可以定位具体原因。`,
      buttons: ['重新加载界面', '打开日志文件夹', '退出应用'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
    if (response === 0) {
      rendererCrashes = []
      gpuCrashes = []
      if (win.isDestroyed()) return
      win.webContents.reload()
    } else if (response === 1) {
      openLogDir()
    } else {
      app.quit()
    }
  } finally {
    dialogOpen = false
  }
}

function retry(win: BrowserWindow, reason: string): void {
  const now = Date.now()
  rendererCrashes = recent(rendererCrashes, now)
  rendererCrashes.push(now)

  if (rendererCrashes.length > MAX_AUTO_RELOADS) {
    error('guard', '界面连续崩溃，停止自动重载', { times: rendererCrashes.length, reason })
    void showRecoveryDialog(
      win,
      '界面反复崩溃',
      `最近 3 分钟内已自动重载 ${MAX_AUTO_RELOADS} 次仍未恢复（原因：${reason}）。\n可以先点「重新加载界面」重试，或打开日志文件夹把日志发给开发者。`
    )
    return
  }

  warn('guard', '界面进程异常，准备自动重载', { reason, attempt: rendererCrashes.length })
  setTimeout(() => {
    if (win.isDestroyed()) return
    try {
      win.webContents.reload()
    } catch (e) {
      errorOf('guard', '自动重载失败', e)
    }
  }, 500)
}

/** 主窗口的崩溃 / 加载失败 / 无响应监听 */
export function installWindowGuards(win: BrowserWindow): void {
  const wc = win.webContents

  wc.on('render-process-gone', (_e, details) => {
    error('guard', '渲染进程退出', { reason: details.reason, exitCode: details.exitCode })
    // 只有「正常退出」才不处理：那是窗口正常关闭
    if (details.reason === 'clean-exit') return
    // killed / crashed / oom / launch-failed / integrity-failure 一律走恢复
    retry(win, `renderer:${details.reason}`)
  })

  wc.on('unresponsive', () => {
    warn('guard', '界面无响应（主线程卡住 30s）')
    // 不立刻重载：大文件转写时 UI 可能只是短暂卡顿
    setTimeout(() => {
      if (win.isDestroyed() || dialogOpen) return
      if (wc.isDestroyed()) return
      void showRecoveryDialog(
        win,
        '界面好像卡住了',
        '如果窗口一直没有反应，可以重新加载界面。正在运行的任务会在后台继续，不会丢。'
      )
    }, 20_000)
  })

  wc.on('responsive', () => info('guard', '界面恢复响应'))

  wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
    if (!isMainFrame) return
    // -3 是主动中断（比如重载），不算错误
    if (code === -3) return
    error('guard', '页面加载失败', { code, description, url })
    void showRecoveryDialog(
      win,
      '界面没能加载出来',
      `错误码 ${code}：${description}\n如果重试仍失败，通常是安装包损坏，重新安装一次即可；数据不受影响。`
    )
  })

  wc.on('preload-error', (_e, preloadPath, err) => {
    errorOf('guard', `preload 脚本出错：${preloadPath}`, err)
  })

  // 渲染进程里 console.error 的内容也收进日志（生产环境看不到 DevTools）
  wc.on('console-message', (_e, level, message, line, sourceId) => {
    if (level < 3) return // 0 verbose / 1 info / 2 warning / 3 error
    warn('renderer-console', message, { source: sourceId, line })
  })

  wc.on('did-finish-load', () => {
    info('guard', '页面加载完成')
  })

  wc.on('destroyed', () => {
    info('guard', '窗口已销毁')
  })
}

/**
 * GPU 进程崩溃。Chromium 通常会自动拉起新的 GPU 进程，但合成器有时恢复不了，
 * 表现就是「窗口在、菜单能点、内容一片白」。这里主动重载一次。
 */
export function installAppGuards(): void {
  app.on('child-process-gone', (_e, details) => {
    if (details.type !== 'GPU') {
      warn('guard', '子进程退出', { type: details.type, reason: details.reason, exitCode: details.exitCode })
      return
    }
    const now = Date.now()
    gpuCrashes = recent(gpuCrashes, now)
    gpuCrashes.push(now)
    error('guard', 'GPU 进程崩溃', { reason: details.reason, exitCode: details.exitCode, times: gpuCrashes.length })

    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed())
    if (!win) return
    if (gpuCrashes.length > 3) {
      warn('guard', 'GPU 反复崩溃，建议关闭硬件加速')
      void showRecoveryDialog(
        win,
        '图形进程反复崩溃',
        '内容区可能变成白屏。可以重新加载界面；若仍反复出现，说明这台机器的显卡驱动与当前 Electron 版本不兼容。'
      )
      return
    }
    setTimeout(() => {
      if (win.isDestroyed()) return
      info('guard', 'GPU 崩溃后重建界面')
      try {
        win.webContents.reload()
      } catch (e) {
        errorOf('guard', 'GPU 崩溃后重载失败', e)
      }
    }, 800)
  })
}
