import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import { MEDIA_EXT } from './media'

/** 固定跳最新 Release 页面；不做热更新，也不替用户下载 */
const RELEASES_LATEST = 'https://github.com/sunlanda/videoscope/releases/latest'
/** mailto 里中文主题需要编码 */
const FEEDBACK_MAIL = 'mailto:relaxto@qq.com?subject=VideoScope%20%E5%8F%8D%E9%A6%88'
/** 当前版本的发布日期，发版时同步改这一行 */
const CURRENT_RELEASE_DATE = '2026-12-01'

function cmpVersion(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

export function buildAppMenu(getWin: () => BrowserWindow | null, openDocs: () => void): void {
  const isMac = process.platform === 'darwin'

  /** 选完文件直接丢给界面，入队逻辑复用「本地解析」那一套 */
  const importMedia = async (): Promise<void> => {
    const r = await dialog.showOpenDialog({
      title: '导入视频或音频（可多选）',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '音视频文件', extensions: MEDIA_EXT.map((e) => e.replace('.', '')) },
        { name: '全部文件', extensions: ['*'] }
      ]
    })
    if (r.canceled || !r.filePaths.length) return
    const w = getWin()
    if (!w || w.isDestroyed()) return
    if (w.isMinimized()) w.restore()
    w.show()
    w.focus()
    w.webContents.send('menu:import', r.filePaths)
  }

  /** 只做「查一下 + 告诉用户」，不下载、不替换文件 */
  const checkUpdate = async (): Promise<void> => {
    const current = app.getVersion()
    let latest = ''
    let latestDate = ''
    let error = ''

    try {
      const res = await fetch('https://api.github.com/repos/sunlanda/videoscope/releases/latest', {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'VideoScope' },
        signal: AbortSignal.timeout(8000)
      })
      if (!res.ok) throw new Error(`GitHub 返回 ${res.status}`)
      const data: any = await res.json()
      latest = String(data?.tag_name || '').replace(/^v/i, '')
      if (data?.published_at) latestDate = new Date(data.published_at).toLocaleDateString('zh-CN')
    } catch (e) {
      error = (e as { message?: string })?.message || '网络异常'
    }

    const hasUpdate = !!latest && cmpVersion(latest, current) > 0
    const detail = [
      `当前版本：${current}（${CURRENT_RELEASE_DATE} 发布）`,
      latest ? `最新版本：${latest}${latestDate ? `（${latestDate} 发布）` : ''}` : '',
      '',
      error
        ? `暂时查不到线上版本：${error}\n可以点「前往下载页」自己看一眼。`
        : hasUpdate
          ? '发现新版本，建议更新。'
          : '已经是最新版本。'
    ]
      .filter(Boolean)
      .join('\n')

    const canDownload = hasUpdate || !!error
    const buttons = canDownload ? ['前往下载页', '稍后'] : ['知道了']
    const r = await dialog.showMessageBox({
      type: hasUpdate ? 'info' : 'none',
      title: '检查更新',
      message: hasUpdate ? `发现新版本 ${latest}` : error ? '检查更新失败' : '已是最新版本',
      detail,
      buttons,
      defaultId: 0,
      cancelId: buttons.length - 1,
      noLink: true
    })
    if (canDownload && r.response === 0) await shell.openExternal(RELEASES_LATEST)
  }

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: '文件',
      submenu: [
        { label: '导入视频或音频…', accelerator: 'CmdOrCtrl+O', click: () => void importMedia() },
        { type: 'separator' },
        isMac ? { role: 'close', label: '关闭窗口' } : { role: 'quit', label: '退出' }
      ]
    },
    { role: 'editMenu', label: '编辑' },
    { role: 'viewMenu', label: '视图' },
    { role: 'windowMenu', label: '窗口' },
    {
      role: 'help',
      label: '帮助',
      submenu: [
        { label: '技术文档', click: openDocs },
        { type: 'separator' },
        { label: '联系开发者反馈问题', click: () => void shell.openExternal(FEEDBACK_MAIL) },
        { label: '检查更新…', click: () => void checkUpdate() }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))

  // 无头环境下没法点菜单，用这个开关把结构打印出来自查
  if (process.env.VS_MENU_DEBUG) {
    const dump = template.map((m) => ({
      label: m.label || m.role,
      items: (m.submenu as Electron.MenuItemConstructorOptions[] | undefined)?.map((s) => s.label || s.role)
    }))
    console.log('MENU_DEBUG ' + JSON.stringify(dump))
  }
}
