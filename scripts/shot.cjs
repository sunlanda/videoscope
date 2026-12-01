// 开发期 UI 自查脚本（不参与打包）：以浏览器模式渲染，自动使用内置示例数据
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

app.disableHardwareAcceleration()
app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu')

const theme = process.env.SHOT_THEME || 'light'
const page = process.env.SHOT_PAGE || 'local'
const out = process.env.SHOT_OUT || `/tmp/vs-${theme}-${page}.png`

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 940,
    show: false,
    backgroundColor: '#f3f4f7',
    webPreferences: { contextIsolation: true, sandbox: false }
  })
  win.webContents.on('console-message', (_e, _l, msg) => {
    if (/error|Error/.test(msg)) console.log('[renderer]', msg.slice(0, 200))
  })
  await win.loadFile(path.join(__dirname, '../out/renderer/index.html'))
  // 折叠状态存在 localStorage，会跨截图残留；每张图都从展开态开始
  await win.webContents.executeJavaScript(`(() => { localStorage.setItem('vs-sidebar-collapsed','0'); return true })()`)
  await win.webContents.reload()
  await new Promise((r) => setTimeout(r, 2000))
  await win.webContents.executeJavaScript(`(() => {
    document.documentElement.dataset.theme='${theme}';
    const items=[...document.querySelectorAll('.nav-item')];
    const list=${JSON.stringify(['local', 'online', 'library', 'kb', 'settings'])};
    const target=list.indexOf('${page}');
    if(target>=0 && items[target]) items[target].click();
    return true })()`)
  await new Promise((r) => setTimeout(r, 1200))
  if (process.env.SHOT_TAB) {
    await win.webContents.executeJavaScript(`(() => {
      const tabs=[...document.querySelectorAll('.set-tab')];
      const el=tabs[${Number(process.env.SHOT_TAB) || 0}];
      if(!el) return false;
      // Radix Tabs 在 mousedown 时激活，单纯 click() 不生效
      const opts={bubbles:true, cancelable:true, button:0};
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.click();
      return true })()`)
    await new Promise((r) => setTimeout(r, 900))
  }
  if (process.env.SHOT_VIEW) {
    await win.webContents.executeJavaScript(`(() => {
      const btns=[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()==='查看');
      btns[0]?.click(); return true })()`)
    await new Promise((r) => setTimeout(r, 1200))
  }
  if (process.env.SHOT_ASK) {
    await win.webContents.executeJavaScript(`document.querySelector('.suggest button')?.click(); true`)
    await new Promise((r) => setTimeout(r, 2800))
  }
  if (process.env.SHOT_SCROLL) {
    await win.webContents.executeJavaScript(`(() => {
      const v=${JSON.stringify(process.env.SHOT_SCROLL)};
      if (v==='bottom') {
        [...document.querySelectorAll('*')]
          .filter(e=>e.scrollHeight>e.clientHeight+40)
          .forEach(e=>{e.scrollTop=e.scrollHeight});
        return true
      }
      const el=document.querySelector(v);
      if(el) el.scrollIntoView({block:'center'});
      return !!el })()`)
    await new Promise((r) => setTimeout(r, 600))
  }
  if (process.env.SHOT_COLLAPSE) {
    await win.webContents.executeJavaScript(`(() => {
      const b=document.querySelector('.side-toggle');
      if(b) b.click(); return !!b })()`)
    await new Promise((r) => setTimeout(r, 700))
  }
  const img = await win.capturePage()
  fs.writeFileSync(out, img.toPNG())
  console.log('saved', out, Math.round(img.getSize().width), 'x', Math.round(img.getSize().height))
  app.quit()
})
