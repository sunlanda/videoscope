const q = new URLSearchParams(location.search)
const url = q.get('u') || ''
const title = q.get('t') || ''

const link =
  'videoscope://parse?url=' +
  encodeURIComponent(url) +
  '&title=' +
  encodeURIComponent(title) +
  '&from=extension'

document.getElementById('u').textContent = url || '（没有拿到链接）'
const open = document.getElementById('open')
open.href = link
document.getElementById('close').addEventListener('click', (e) => {
  e.preventDefault()
  window.close()
})

if (!url) {
  document.body.dataset.state = 'manual'
} else {
  // 稍等一下再触发，避免页面还没渲染就被系统弹窗盖住
  setTimeout(() => {
    try {
      location.href = link
    } catch {
      document.body.dataset.state = 'manual'
    }
  }, 180)
}

// 2.5 秒后仍在前台，说明唤起没成功（未安装 / 被拦），切成手动模式
setTimeout(() => {
  if (document.hasFocus()) document.body.dataset.state = 'manual'
  else window.close()
}, 2600)
