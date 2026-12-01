// 生成 Chrome 插件图标（16/32/48/128）。与桌面端图标同一套视觉：
// npx electron scripts/make-ext-icons.cjs
const { app, BrowserWindow, nativeImage } = require('electron')
const path = require('path')
const fs = require('fs')

app.disableHardwareAcceleration()
app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu')

const OUT = path.join(__dirname, '..', 'chrome-extension', 'icons')

const PAINT = `
(() => {
  const S = 512, B = 440, R = 104, off = (S - B) / 2;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');

  const lg = g.createLinearGradient(off, off, off + B, off + B);
  lg.addColorStop(0, '#FFA8C5');
  lg.addColorStop(0.52, '#FB7299');
  lg.addColorStop(1, '#E4547F');
  g.fillStyle = lg;
  g.beginPath();
  g.roundRect(off, off, B, B, R);
  g.fill();

  g.save();
  g.beginPath(); g.roundRect(off, off, B, B, R); g.clip();
  const hl = g.createRadialGradient(off + B * 0.25, off - B * 0.08, 0, off + B * 0.25, off - B * 0.08, B * 0.9);
  hl.addColorStop(0, 'rgba(255,255,255,0.34)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hl; g.fillRect(off, off, B, B);
  g.restore();

  // 声波柱
  const bars = [[0.30, 0.30], [0.43, 0.52], [0.56, 0.40]];
  const bw = 22, cy = off + B * 0.5;
  g.fillStyle = '#ffffff';
  for (const [rx, rh] of bars) {
    const cx = off + B * rx, h = B * rh;
    g.beginPath(); g.roundRect(cx - bw / 2, cy - h / 2, bw, h, bw / 2); g.fill();
  }

  // 播放三角
  g.beginPath();
  g.moveTo(off + B * 0.665, off + B * 0.325);
  g.lineTo(off + B * 0.665, off + B * 0.675);
  g.lineTo(off + B * 0.845, off + B * 0.5);
  g.closePath();
  g.fill();

  return c.toDataURL('image/png');
})()
`

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 100, height: 100, show: false, webPreferences: { contextIsolation: false, sandbox: false } })
  await win.loadURL('data:text/html,<html><body></body></html>')
  const dataUrl = await win.webContents.executeJavaScript(PAINT)
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64')
  const img = nativeImage.createFromBuffer(buf)
  fs.mkdirSync(OUT, { recursive: true })
  for (const size of [16, 32, 48, 128]) {
    fs.writeFileSync(path.join(OUT, `icon${size}.png`), img.resize({ width: size, height: size, quality: 'best' }).toPNG())
  }
  console.log('ext icons ok ->', OUT)
  app.quit()
})
