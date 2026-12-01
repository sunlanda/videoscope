import os from 'node:os'
import path from 'node:path'
import { app } from 'electron'

/**
 * 应用对外显示名统一为 VideoScope，但数据目录刻意沿用旧名 video-analysis。
 * 这样老用户的模型、文稿、合集索引原地可用：不迁移、不复制、不删数据，零风险。
 *
 * 必须在任何模块读取 userData 之前调用（见 index.ts 顶部），
 * 否则 Electron 会先按 productName 建出 VideoScope 空目录，导致读不到旧数据。
 */
const DATA_DIR = 'video-analysis'

/** macOS: ~/Library/Application Support；Windows: %APPDATA%；Linux: ~/.config */
function appDataBase(): string {
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support')
  if (process.platform === 'win32') return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  return process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
}

export function setupUserDataDir(): void {
  try {
    app.setPath('userData', path.join(appDataBase(), DATA_DIR))
  } catch {
    // 极端情况下退回 Electron 默认目录，避免启动失败
  }
}
