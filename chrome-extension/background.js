/**
 * background：收到内容脚本的解析请求后，开一个中转页把 videoscope:// 打出去。
 * 为什么不在内容脚本里直接 location.href = videoscope:// ？
 * 页面会跳走 / 被站点 CSP 拦；扩展页面里触发最稳，而且中转页可以自己关掉。
 */

const LAUNCH = 'launch.html'

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'vs:parse') return
  const url = String(msg.url || '')
  if (!/^https?:\/\//i.test(url)) {
    sendResponse({ ok: false, error: 'bad url' })
    return true
  }
  const target =
    chrome.runtime.getURL(LAUNCH) +
    '?u=' +
    encodeURIComponent(url) +
    '&t=' +
    encodeURIComponent(String(msg.title || '').slice(0, 120))
  chrome.tabs.create({ url: target, active: true }, (tab) => {
    sendResponse({ ok: !!tab, tabId: tab && tab.id })
  })
  return true
})

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get({ vsEnabled: true, vsMinWidth: 320 }, (v) => {
    chrome.storage.local.set({
      vsEnabled: v.vsEnabled !== false,
      vsMinWidth: Number(v.vsMinWidth) || 320
    })
  })
})
