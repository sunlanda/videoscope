import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

/**
 * v1.0.2 起项目名从 video-analysis 统一为 VideoScope。
 * Electron 的 userData 默认目录随应用名变化，老用户会有 1.5GB 模型和全部文稿留在旧目录。
 * 这里在 app ready 之前做一次原子迁移：同盘 rename 是瞬时的，不复制、不删除、零丢失。
 */
export const APP_DATA_DIR = 'VideoScope'
const LEGACY_DIR = 'video-analysis'

function log(msg: string): void {
  try {
    fs.appendFileSync(path.join(process.env.TMPDIR || '/tmp', 'videoscope-migrate.log'), `${new Date().toISOString()} ${msg}\n`)
  } catch {}
}

export function setupUserDataDir(): void {
  try {
    const base = app.getPath('appData')
    const target = path.join(base, APP_DATA_DIR)
    const legacy = path.join(base, LEGACY_DIR)
    log(`base=${base} target=${target} legacyExists=${fs.existsSync(legacy)} targetExists=${fs.existsSync(target)}`)

    if (target !== legacy && !fs.existsSync(target) && fs.existsSync(legacy)) {
      fs.renameSync(legacy, target)
      log('renamed ok')

      // settings.json 里写死了 dataDir 绝对路径，一并改掉
      const settingsFile = path.join(target, 'settings.json')
      if (fs.existsSync(settingsFile)) {
        const raw = fs.readFileSync(settingsFile, 'utf8')
        const json = JSON.parse(raw)
        if (typeof json.dataDir === 'string' && json.dataDir.includes(LEGACY_DIR)) {
          json.dataDir = json.dataDir.split(LEGACY_DIR).join(APP_DATA_DIR)
          fs.writeFileSync(settingsFile, JSON.stringify(json, null, 2))
          log('settings.json dataDir updated')
        }
      }
    }

    app.setPath('userData', target)
    log(`setPath userData=${app.getPath('userData')}`)
  } catch (e) {
    // 迁移失败就继续用旧目录，绝不因迁移问题阻断启动
    log(`failed: ${String(e)}`)
    try {
      app.setPath('userData', path.join(app.getPath('appData'), LEGACY_DIR))
    } catch {}
  }
}
