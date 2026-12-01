import path from 'node:path'
import type { AppSettings } from '@shared/types'
import { createDefaultSettings } from '@shared/defaults'
import { appRoot, dataRoot, readJson, setDataRoot, settingsFile, writeJson } from './storage'

export const defaultSettings = (): AppSettings => createDefaultSettings(path.join(appRoot(), 'data'))

let cache: AppSettings | null = null

function merge<T extends Record<string, any>>(base: T, patch: any): T {
  const out: any = Array.isArray(base) ? [...(base as any)] : { ...base }
  for (const [k, v] of Object.entries(patch || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base && typeof (base as any)[k] === 'object') {
      out[k] = merge((base as any)[k], v)
    } else if (v !== undefined) {
      out[k] = v
    }
  }
  return out
}

export function getSettings(): AppSettings {
  if (cache) return cache
  const saved = readJson<Partial<AppSettings>>(settingsFile(), {})
  cache = merge(defaultSettings(), saved)
  if (!cache.dataDir) cache.dataDir = path.join(appRoot(), 'data')
  setDataRoot(cache.dataDir)
  return cache
}

export function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const next = merge(getSettings(), patch)
  cache = next
  writeJson(settingsFile(), next)
  if (next.dataDir) {
    setDataRoot(next.dataDir)
    // 触发目录初始化
    dataRoot()
  }
  return next
}

/** 供主进程内部读取最新值（避免闭包捕获旧对象） */
export const S = {
  get value(): AppSettings {
    return getSettings()
  }
}
