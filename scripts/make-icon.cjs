// 生成应用图标：用渲染进程的 canvas 画 1024×1024 带透明通道的 PNG，再交给 iconutil 打包。
// 只在换图标时手动跑一次：npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const { execFileSync } = require('child_process')

app.disableHardwareAcceleration()
app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu')

const ROOT = path.join(__dirname, '..')
const RES = path.join(ROOT, 'resources')

const PAINT = `
(() => {
  const S = 1024, B = 824, R = 186, off = (S - B) / 2;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');

  const bodyPath = (ctx, x, y) => {
    ctx.beginPath();
    ctx.roundRect(x, y, B, B, R);
  };

  // 不加外部投影：Dock / Finder 会自己叠一层，重复投影会发脏
  // 主题渐变底
  const lg = g.createLinearGradient(off, off, off + B, off + B);
  // 与主品牌一致：贴近 B 站粉 #FB7299 的粉色渐变
  lg.addColorStop(0, '#FFA8C5');
  lg.addColorStop(0.52, '#FB7299');
  lg.addColorStop(1, '#E4547F');
  g.fillStyle = lg;
  bodyPath(g, off, off);
  g.fill();

  // 只在高光区域裁剪
  g.save();
  bodyPath(g, off, off);
  g.clip();
  const hl = g.createRadialGradient(off + B * 0.24, off - B * 0.1, 0, off + B * 0.24, off - B * 0.1, B * 0.95);
  hl.addColorStop(0, 'rgba(255,255,255,0.34)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hl;
  g.fillRect(off, off, B, B);

  // 底部压暗，让白色元素更跳
  const dk = g.createLinearGradient(off, off + B * 0.55, off, off + B);
  dk.addColorStop(0, 'rgba(0,0,0,0)');
  dk.addColorStop(1, 'rgba(92,16,48,0.24)');
  g.fillStyle = dk;
  g.fillRect(off, off, B, B);
  g.restore();

  // 声波柱
  const bars = [
    [0.275, 0.235], [0.395, 0.42], [0.515, 0.60], [0.635, 0.36], [0.755, 0.185]
  ];
  const bw = 36, cy = off + B * 0.49;
  g.fillStyle = '#ffffff';
  for (const [rx, rh] of bars) {
    const cx = off + B * rx, h = B * rh;
    g.beginPath();
    g.roundRect(cx - bw / 2, cy - h / 2, bw, h, bw / 2);
    g.fill();
  }

  // 右下角播放三角
  g.globalAlpha = 1;
  g.beginPath();
  g.moveTo(off + B * 0.695, off + B * 0.700);
  g.lineTo(off + B * 0.695, off + B * 0.858);
  g.lineTo(off + B * 0.835, off + B * 0.779);
  g.closePath();
  g.fill();

  return c.toDataURL('image/png');
})()
`

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 200,
    height: 200,
    show: false,
    webPreferences: { contextIsolation: false, sandbox: false }
  })
  await win.loadURL('data:text/html,<html><body></body></html>')
  const dataUrl = await win.webContents.executeJavaScript(PAINT)
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64')

  os_ensure(RES)
  fs.writeFileSync(path.join(RES, 'icon.png'), buf)

  const iconset = path.join(RES, 'icon.iconset')
  fs.rmSync(iconset, { recursive: true, force: true })
  fs.mkdirSync(iconset)

  // iconutil 需要固定文件名
  const { nativeImage } = require('electron')
  const img = nativeImage.createFromBuffer(buf)
  for (const size of [16, 32, 128, 256, 512]) {
    fs.writeFileSync(
      path.join(iconset, `icon_${size}x${size}.png`),
      img.resize({ width: size, height: size, quality: 'best' }).toPNG()
    )
    fs.writeFileSync(
      path.join(iconset, `icon_${size}x${size}@2x.png`),
      img.resize({ width: size * 2, height: size * 2, quality: 'best' }).toPNG()
    )
  }

  try {
    execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(RES, 'icon.icns')])
    fs.rmSync(iconset, { recursive: true, force: true })
    console.log('icon.icns ok')
  } catch (e) {
    console.log('iconutil failed:', e.message)
  }

  fs.mkdirSync(path.join(ROOT, 'docs/screenshots'), { recursive: true })
  fs.writeFileSync(
    path.join(ROOT, 'docs/screenshots/app-icon.png'),
    img.resize({ width: 256, height: 256, quality: 'best' }).toPNG()
  )
  console.log('icon.png ok', buf.length, 'bytes')
  app.quit()
})

function os_ensure(dir) {
  fs.mkdirSync(dir, { recursive: true })
}
