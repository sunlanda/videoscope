/**
 * 校验内置文档：用与 src/main/docs.ts 相同的 vsdocs:// 映射加载 VitePress 产物，
 * 检查首页与内页是否真的渲染出来，并截图到 /tmp。
 *
 * 用法：env -u ELECTRON_RUN_AS_NODE npx electron scripts/docs-check.cjs
 */
const { app, BrowserWindow, protocol, net } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

// 沙箱/无头环境下 GPU 进程起不来，与 shot.cjs 保持一致
app.disableHardwareAcceleration()
app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu')

protocol.registerSchemesAsPrivileged([
  { scheme: 'vsdocs', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
])

const root = path.join(__dirname, '../docs-site/.vitepress/dist')

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

app.whenReady().then(async () => {
  protocol.handle('vsdocs', async (req) => {
    let rel = decodeURIComponent(new URL(req.url).pathname)
    if (!rel || rel === '/') rel = '/index.html'
    const target = path.join(root, rel)
    if (!target.startsWith(root)) return new Response('404', { status: 404 })
    try {
      return await net.fetch(pathToFileURL(target).toString())
    } catch {
      try {
        return await net.fetch(pathToFileURL(path.join(target, 'index.html')).toString())
      } catch {
        return new Response('404', { status: 404 })
      }
    }
  })

  const win = new BrowserWindow({
    width: 1200,
    height: 860,
    show: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false }
  })

  try {
    await win.loadURL('vsdocs://docs/index.html')
    await wait(1800)

    const home = await win.webContents.executeJavaScript(`(() => ({
      title: document.title,
      h1: document.querySelector('h1')?.textContent?.trim() || '',
      sidebarItems: document.querySelectorAll('.VPSidebarItem').length,
      firstLinks: [...document.querySelectorAll('a')].slice(0, 6).map(a => a.getAttribute('href')),
      bg: getComputedStyle(document.body).backgroundColor,
      navH: document.querySelector('.VPNav')?.getBoundingClientRect().height ?? 0,
      heroTop: document.querySelector('.VPHero')?.getBoundingClientRect().top ?? -1,
      nameTop: document.querySelector('.VPHero .name')?.getBoundingClientRect().top ?? -1,
      heroPadTop: document.querySelector('.VPHero') ? getComputedStyle(document.querySelector('.VPHero')).paddingTop : '',
      scrollY: window.scrollY,
      bodyPadTop: getComputedStyle(document.body).paddingTop
    }))()`)
    console.log('HOME', JSON.stringify(home))
    await win.webContents.executeJavaScript('window.scrollTo(0, 0)')
    await wait(400)
    fs.writeFileSync('/tmp/vs-docs-home.png', (await win.capturePage()).toPNG())

    await win.loadURL('vsdocs://docs/guide/ip-knowledge-base.html')
    await wait(1200)
    const inner = await win.webContents.executeJavaScript(`(() => ({
      title: document.title,
      h1: document.querySelector('h1')?.textContent?.trim() || '',
      h2count: document.querySelectorAll('h2').length,
      hasOutline: !!document.querySelector('.VPDocOutlineItem')
    }))()`)
    console.log('INNER', JSON.stringify(inner))
    fs.writeFileSync('/tmp/vs-docs-inner.png', (await win.capturePage()).toPNG())

    await win.loadURL('vsdocs://docs/guide/faq.html')
    await wait(1000)
    fs.writeFileSync('/tmp/vs-docs-faq.png', (await win.capturePage()).toPNG())

    // 插件教程页：重点确认三张图在自定义协议下能真的加载出来
    await win.loadURL('vsdocs://docs/guide/chrome-extension.html')
    await wait(1600)
    const ext = await win.webContents.executeJavaScript(`(() => {
      const imgs = [...document.querySelectorAll('.vp-doc img')].map((i) => ({
        src: i.getAttribute('src'),
        w: i.naturalWidth,
        h: i.naturalHeight,
        ok: i.naturalWidth > 0
      }))
      return {
        title: document.title,
        h1: document.querySelector('h1')?.textContent?.trim() || '',
        imgCount: imgs.length,
        broken: imgs.filter((i) => !i.ok).map((i) => i.src),
        imgs
      }
    })()`)
    console.log('EXT', JSON.stringify(ext))
    await win.webContents.executeJavaScript('window.scrollTo(0, 0)')
    await wait(300)
    fs.writeFileSync('/tmp/vs-docs-ext.png', (await win.capturePage()).toPNG())
    console.log('DONE')
  } catch (e) {
    console.error('FAIL', e)
  } finally {
    app.quit()
  }
})
