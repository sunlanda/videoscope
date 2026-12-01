import { app, BrowserWindow, net, protocol } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * 内置技术文档：VitePress 构建出的静态站点就在应用资源里，用自定义协议读本地文件。
 * 不占端口、不联网，断网也能看。
 *
 * VitePress 默认 base 是 '/'，页面里引用 /assets/x.css；
 * 用 vsdocs://docs/index.html 打开时 host 固定为 docs，pathname 正好是 /assets/x.css，
 * 直接映射回 dist 目录即可，不需要改 base。
 */
const SCHEME = 'vsdocs'

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
  }
])

let docsWin: BrowserWindow | null = null

function docsRoot(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'docs')
    : path.join(app.getAppPath(), 'docs-site/.vitepress/dist')
}

export function registerDocsProtocol(): void {
  protocol.handle(SCHEME, async (req) => {
    const root = docsRoot()
    let rel = decodeURIComponent(new URL(req.url).pathname)
    if (!rel || rel === '/') rel = '/index.html'

    const target = path.join(root, rel)
    // 防目录穿越
    if (!target.startsWith(root)) return new Response('Not found', { status: 404 })

    try {
      return await net.fetch(pathToFileURL(target).toString())
    } catch {
      // /guide/ 这种目录形式补 index.html
      try {
        return await net.fetch(pathToFileURL(path.join(target, 'index.html')).toString())
      } catch {
        return new Response('未找到该文档页面', { status: 404 })
      }
    }
  })
}

export function openDocsWindow(icon?: Electron.NativeImage): void {
  if (docsWin && !docsWin.isDestroyed()) {
    docsWin.show()
    docsWin.focus()
    return
  }

  docsWin = new BrowserWindow({
    width: 1200,
    height: 860,
    minWidth: 900,
    minHeight: 620,
    title: 'VideoScope 使用手册',
    backgroundColor: '#ffffff',
    ...(icon && !icon.isEmpty() ? { icon } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  docsWin.on('closed', () => {
    docsWin = null
  })

  void docsWin.loadURL(`${SCHEME}://docs/index.html`)
}
