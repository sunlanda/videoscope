/**
 * 插件端到端（Electron 真实加载 unpacked 扩展）
 *
 * 覆盖：
 *   1. Chromium 是否接受这份 manifest —— 打包报错就在这一步暴露
 *   2. 内容脚本是否注入、按钮定位是否贴住视频右下角
 *   3. 视频播放 / 悬停时按钮是否可见
 *   4. 中转页是否真的发出 videoscope:// 链接，且能被桌面端解析回来
 *
 * 运行：env -u ELECTRON_RUN_AS_NODE npx electron tests/extension.e2e.cjs
 */
const { app, BrowserWindow, session } = require('electron')
const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')

const ROOT = path.resolve(__dirname, '..')
const EXT = process.env.EXT_DIR || path.join(ROOT, 'chrome-extension')
const { parseDeepLink } = require('./.deeplink.cjs')

app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu')
app.disableHardwareAcceleration()

let pass = 0
let fail = 0
function ok(cond, msg, detail) {
  if (cond) {
    pass++
    console.log('  ✓', msg)
  } else {
    fail++
    console.log('  ✗', msg, detail ? `\n      ${detail}` : '')
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>测试视频页</title>
<link rel="canonical" href="http://canonical.example.com/v/1">
</head><body style="margin:0;background:#111">
<video id="v" width="880" height="500" muted autoplay playsinline></video>
<script>
  const v = document.getElementById('v');
  const c = document.createElement('canvas');
  c.width = 880; c.height = 500;
  const ctx = c.getContext('2d');
  let t = 0;
  setInterval(() => {
    t += 0.04;
    ctx.fillStyle = 'hsl(' + ((t * 40) % 360) + ',60%,45%)';
    ctx.fillRect(0, 0, 880, 500);
  }, 40);
  v.srcObject = c.captureStream(25);
  v.play().catch(() => {});
</script>
</body></html>`

app.whenReady().then(async () => {
  console.log('\nA. 扩展加载')

  let ext
  try {
    ext = await session.defaultSession.loadExtension(EXT, { allowFileAccess: true })
    ok(true, `Chromium 接受了这份 manifest（${ext.name} v${ext.version}）`)
  } catch (e) {
    ok(false, 'Chromium 接受了这份 manifest', e.message)
    return done()
  }

  const server = http.createServer((_r, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(PAGE)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port

  const win = new BrowserWindow({
    width: 1100,
    height: 820,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  })

  await win.loadURL(`http://127.0.0.1:${port}/`)
  await sleep(2200)

  console.log('\nB. 视频页注入')
  const s = await win.webContents.executeJavaScript(`(() => {
    const b = document.getElementById('vs-sniffer-btn')
    const v = document.getElementById('v')
    const br = b && b.getBoundingClientRect()
    const vr = v.getBoundingClientRect()
    return {
      hasBtn: !!b,
      label: b ? b.textContent.trim() : '',
      visible: b ? b.dataset.visible : null,
      btn: br ? { x: br.x, y: br.y, w: br.width, h: br.height } : null,
      video: { x: vr.x, y: vr.y, w: vr.width, h: vr.height, bottom: vr.bottom, right: vr.right },
      paused: v.paused,
      opacity: b ? getComputedStyle(b).opacity : null,
      pointer: b ? getComputedStyle(b).pointerEvents : null,
      bg: b ? getComputedStyle(b).backgroundImage : null
    }
  })()`)

  ok(s.hasBtn, '内容脚本在视频页注入了悬浮按钮')
  ok(s.label === 'VideoScope', `按钮文案正确（${s.label}）`)
  ok(s.paused === false, '测试页视频正在播放（模拟真实观看）')
  ok(s.visible === '1', '视频播放时按钮自动显示')
  ok(s.opacity === '1' && s.pointer === 'auto', '显示状态下可点击（opacity 1 / pointer-events auto）')

  // 定位：贴视频右下角，但整体上抬约 60px，避开播放器自己的进度条 / 全屏按钮
  if (s.btn && s.video) {
    const inRight = Math.abs(s.btn.x + s.btn.w - s.video.right) < 40
    const gap = s.video.bottom - (s.btn.y + s.btn.h)
    ok(inRight && gap > 55 && gap < 95, `按钮在右下角且上抬避开控件（距底边 ${Math.round(gap)}px）`, JSON.stringify({ btn: s.btn, video: s.video }))
    ok(s.btn.x >= 0 && s.btn.y >= 0, '按钮没有跑到视口外')
    ok(s.btn.y >= s.video.y, '上抬后仍留在视频画面内')
  }

  // 品牌色：这次顺手修的点，防止再退化回紫色
  ok(/255,\s*168,\s*197|251,\s*114,\s*153/.test(s.bg || ''), `按钮用的是品牌粉（${(s.bg || '').slice(0, 60)}…）`)

  const shotDir = path.join(ROOT, 'docs/screenshots')
  fs.mkdirSync(shotDir, { recursive: true })
  fs.writeFileSync(path.join(shotDir, 'extension-button.png'), (await win.capturePage()).toPNG())
  console.log('    截图：docs/screenshots/extension-button.png')

  console.log('\nC. 中转页与唤起链接')

  const launch = new BrowserWindow({
    width: 520,
    height: 560,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  })

  // 拦截导航，把真正要交给系统的 videoscope:// 拿到手（同时避免真的弹出应用）
  let captured = null
  launch.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('videoscope://')) {
      e.preventDefault()
      if (!captured) captured = url
    }
  })

  const testUrl = 'https://www.bilibili.com/video/BV1xx411c7mD?p=2&t=10&spm_id_from=333.999'
  const testTitle = '测试视频 & 标题 #1'

  await launch.loadFile(path.join(EXT, 'launch.html'), {
    query: { u: testUrl, t: testTitle }
  })

  const pageState = await launch.webContents.executeJavaScript(`(() => ({
    title: document.title,
    href: document.getElementById('open')?.getAttribute('href') || '',
    shown: document.getElementById('u')?.textContent || '',
    state: document.body.dataset.state || 'auto'
  }))()`)

  ok(pageState.href.startsWith('videoscope://parse?'), '中转页按钮指向 videoscope:// 协议')
  ok(pageState.shown === testUrl, '中转页展示的正是要解析的地址')

  const parsed = parseDeepLink(pageState.href)
  ok(!!parsed, '桌面端能解析这个链接')
  ok(parsed?.url === testUrl, '地址原样还原（查询串没被截断）', parsed?.url)
  ok(parsed?.title === testTitle, '标题原样还原（含 & 与中文）', parsed?.title)
  ok(parsed?.from === 'extension', '带上来源标记，桌面端可区分插件唤起')

  // 自动跳转是否真的发生（180ms 后）
  await sleep(700)
  ok(!!captured, '中转页自动发起了系统唤起（无需用户再点一次）')
  if (captured) {
    const p2 = parseDeepLink(captured)
    ok(p2?.url === testUrl, '真正发给系统的地址也是正确的', captured.slice(0, 100))
  }

  fs.writeFileSync(path.join(shotDir, 'extension-launch.png'), (await launch.capturePage()).toPNG())
  console.log('    截图：docs/screenshots/extension-launch.png')

  console.log('\nD. 缺少参数时的兜底')
  captured = null
  await launch.loadFile(path.join(EXT, 'launch.html'), { query: { u: '', t: '' } })
  await sleep(400)
  const empty = await launch.webContents.executeJavaScript(`(() => ({
    state: document.body.dataset.state || 'auto',
    shown: document.getElementById('u')?.textContent || ''
  }))()`)
  ok(empty.state === 'manual', '没有地址时切到手动模式，不会白屏')
  ok(empty.shown.includes('没有拿到链接'), '明确提示没拿到链接')

  server.close()
  win.destroy()
  launch.destroy()
  done()
})

function done() {
  console.log(`\n${'─'.repeat(52)}`)
  if (fail === 0) console.log(`全部通过：${pass} 项`)
  else console.log(`通过 ${pass} 项，失败 ${fail} 项`)
  app.exit(fail === 0 ? 0 : 1)
}
