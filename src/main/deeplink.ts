import type { DeepLinkInput } from '@shared/types'

/**
 * 解析外部唤起链接：
 *   videoscope://parse?url=https%3A%2F%2F...&title=...
 *   videoscope:///parse?url=...
 * 单独成模块，方便自检脚本直接测，不用起 Electron 窗口。
 */
export function parseDeepLink(raw: string, protocol = 'videoscope'): DeepLinkInput | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    if (u.protocol !== `${protocol}:`) return null
    const action = (u.hostname || u.pathname.replace(/^\/+/, '')).toLowerCase()
    if (action && action !== 'parse') return null
    const url = u.searchParams.get('url') || u.searchParams.get('u')
    if (!url || !/^https?:\/\//i.test(url)) return null
    return {
      url,
      title: u.searchParams.get('title') || undefined,
      from: u.searchParams.get('from') || 'extension'
    }
  } catch {
    return null
  }
}
