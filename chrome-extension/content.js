/**
 * VideoScope 视频嗅探 —— 内容脚本
 *
 * 在页面任意 <video> 的右下角浮一个按钮，点一下就把当前页链接丢给本机应用。
 * 不依赖站点私有接口，所以 B 站 / 抖音 / 小红书 / YouTube / 各种自建播放器都能用。
 */
;(() => {
  if (window.__vsSnifferLoaded) return
  window.__vsSnifferLoaded = true

  const state = {
    enabled: true,
    minWidth: 320,
    hoverBtn: false,
    target: null,
    timer: 0
  }

  const BTN_ID = 'vs-sniffer-btn'

  /* ------------------------------ 配置 ------------------------------ */
  try {
    chrome.storage.local.get({ vsEnabled: true, vsMinWidth: 320 }, (v) => {
      state.enabled = v.vsEnabled !== false
      state.minWidth = Number(v.vsMinWidth) || 320
      tick()
    })
    chrome.storage.onChanged.addListener((ch) => {
      if (ch.vsEnabled) state.enabled = ch.vsEnabled.newValue !== false
      if (ch.vsMinWidth) state.minWidth = Number(ch.vsMinWidth.newValue) || 320
      if (!state.enabled) removeBtn()
      tick()
    })
  } catch {
    /* 扩展上下文失效（重载插件后旧页面），忽略 */
  }

  /* ------------------------------ 按钮 ------------------------------ */
  function ensureBtn() {
    let btn = document.getElementById(BTN_ID)
    if (btn) return btn
    btn = document.createElement('button')
    btn.id = BTN_ID
    btn.type = 'button'
    btn.title = '用 VideoScope 解析这个视频'
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">' +
      '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h7A2.5 2.5 0 0 1 16 6.5v11A2.5 2.5 0 0 1 13.5 20h-7A2.5 2.5 0 0 1 4 17.5z" fill="currentColor" opacity=".85"/>' +
      '<path d="M17.6 9.2 21 7.1v9.8l-3.4-2.1z" fill="currentColor" opacity=".55"/>' +
      '</svg><span>VideoScope</span>'
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      void send()
    })
    btn.addEventListener('mouseenter', () => {
      state.hoverBtn = true
    })
    btn.addEventListener('mouseleave', () => {
      state.hoverBtn = false
      tick()
    })
    // 捕获阶段拦掉站点自己的点击处理
    btn.addEventListener('pointerdown', (e) => e.stopPropagation())

    const host = document.fullscreenElement || document.body
    host.appendChild(btn)
    return btn
  }

  function removeBtn() {
    const b = document.getElementById(BTN_ID)
    if (b) b.remove()
    state.target = null
  }

  /* ------------------------------ 选片 ------------------------------ */
  function candidates() {
    const list = []
    document.querySelectorAll('video').forEach((v) => {
      const r = v.getBoundingClientRect()
      if (r.width < state.minWidth || r.height < 120) return
      // 元素在视口内
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return
      const style = getComputedStyle(v)
      if (style.visibility === 'hidden' || style.display === 'none') return
      list.push({ v, area: r.width * r.height, playing: !v.paused && v.currentTime > 0 })
    })
    return list.sort((a, b) => {
      if (a.playing !== b.playing) return a.playing ? -1 : 1
      return b.area - a.area
    })
  }

  function pick() {
    const list = candidates()
    if (!list.length) return null
    return list[0].v
  }

  /* ------------------------------ 定位 ------------------------------ */
  // 播放器自己的控件（进度条、全屏、设置）都挤在右下角，按钮整体再往上抬一截
  const BOTTOM_LIFT = 60

  function place(v) {
    const btn = ensureBtn()
    const r = v.getBoundingClientRect()
    const w = btn.offsetWidth || 118
    const h = btn.offsetHeight || 30
    const left = Math.min(innerWidth - w - 8, Math.max(8, r.right - w - 14))
    // 上抬后仍要留在视频范围内，短播放器时不至于飘到画面上方
    const wanted = r.bottom - h - 14 - BOTTOM_LIFT
    const top = Math.min(innerHeight - h - 8, Math.max(Math.max(8, r.top + 8), wanted))
    btn.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
  }

  function tick() {
    if (!state.enabled) return
    const v = state.target && document.contains(state.target) ? state.target : pick()
    if (!v) {
      const b = document.getElementById(BTN_ID)
      if (b && !state.hoverBtn) b.dataset.visible = '0'
      return
    }
    state.target = v
    const btn = ensureBtn()
    place(v)
    const show = state.hoverBtn || !v.paused
    btn.dataset.visible = show ? '1' : '0'
  }

  /* ------------------------------ 事件 ------------------------------ */
  document.addEventListener(
    'mouseover',
    (e) => {
      const path = e.composedPath ? e.composedPath() : []
      const v = path.find((n) => n && n.tagName === 'VIDEO') || (e.target && e.target.closest && e.target.closest('video'))
      if (v) {
        state.target = v
        tick()
      }
    },
    true
  )

  document.addEventListener(
    'mouseout',
    (e) => {
      const to = e.relatedTarget
      if (to && (to.id === BTN_ID || (to.closest && to.closest(`#${BTN_ID}`)))) return
      setTimeout(tick, 120)
    },
    true
  )

  addEventListener('scroll', tick, { passive: true })
  addEventListener('resize', tick, { passive: true })
  document.addEventListener('fullscreenchange', () => {
    const b = document.getElementById(BTN_ID)
    if (b) b.remove()
    state.target = null
    tick()
  })

  // 播放器多是动态插入的，低频轮询兜底
  state.timer = setInterval(tick, 700)

  /* ------------------------------ 发送 ------------------------------ */
  function pageUrl() {
    const canonical = document.querySelector('link[rel="canonical"]')
    const href = (canonical && canonical.href) || location.href
    return href.split('#')[0]
  }

  function send() {
    const payload = {
      type: 'vs:parse',
      url: pageUrl(),
      title: (document.title || '').trim().slice(0, 120)
    }
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(payload, (res) => {
          flash(res && res.ok ? '已发送到 VideoScope' : '请确认已安装 VideoScope 应用')
          resolve(res)
        })
      } catch {
        flash('扩展已更新，请刷新页面')
        resolve(null)
      }
    })
  }

  function flash(text) {
    const btn = document.getElementById(BTN_ID)
    if (!btn) return
    const label = btn.querySelector('span')
    if (!label) return
    const old = label.textContent
    label.textContent = text
    btn.dataset.visible = '1'
    setTimeout(() => {
      label.textContent = old
    }, 1800)
  }
})()
