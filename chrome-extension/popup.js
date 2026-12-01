const $ = (id) => document.getElementById(id)

let current = { url: '', title: '' }

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0]
  if (!tab) return
  current = { url: tab.url || '', title: tab.title || '' }
  $('title').textContent = current.title || '未命名标签页'
  $('url').textContent = current.url
  $('parse').disabled = !/^https?:\/\//i.test(current.url)
})

$('parse').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'vs:parse', url: current.url, title: current.title }, () => {
    window.close()
  })
})

chrome.storage.local.get({ vsEnabled: true, vsMinWidth: 320 }, (v) => {
  $('enabled').checked = v.vsEnabled !== false
  $('minWidth').value = String(v.vsMinWidth || 320)
})

$('enabled').addEventListener('change', (e) => {
  chrome.storage.local.set({ vsEnabled: e.target.checked })
})

$('minWidth').addEventListener('change', (e) => {
  chrome.storage.local.set({ vsMinWidth: Number(e.target.value) })
})
