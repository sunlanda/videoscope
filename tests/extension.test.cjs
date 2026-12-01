/**
 * Chrome 插件测试
 *
 * 用法：
 *   node tests/extension.test.cjs            # 静态校验 + 浏览器端到端（无副作用）
 *   node tests/extension.test.cjs --live     # 追加真机唤起测试（会往队列加一条任务）
 *
 * 三层验证：
 *   1. 静态：manifest 合法性、文件完整性、权限与 API 匹配（本次 _locales 报错就属于这层）
 *   2. 运行时：vm 里跑 background.js，验证消息协议与 URL 交接
 *   3. 浏览器：Chrome for Testing 真实加载扩展，验证注入、点击、唤起链接
 */
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const EXT = path.join(ROOT, 'chrome-extension')
const LIVE = process.argv.includes('--live')

let pass = 0
let fail = 0
const failures = []

function ok(cond, msg, detail) {
  if (cond) {
    pass++
    console.log('  ✓', msg)
  } else {
    fail++
    failures.push(msg)
    console.log('  ✗', msg, detail ? `\n      ${detail}` : '')
  }
}

function group(name) {
  console.log(`\n${name}`)
}

/* ============================ 1. 静态校验 ============================ */
group('1. manifest 与文件完整性')

const manifestRaw = fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')
let manifest
try {
  manifest = JSON.parse(manifestRaw)
  ok(true, 'manifest.json 是合法 JSON')
} catch (e) {
  ok(false, 'manifest.json 是合法 JSON', e.message)
  process.exit(1)
}

ok(manifest.manifest_version === 3, `manifest_version 是 3（实际 ${manifest.manifest_version}）`)

// 本次真实报错：有 _locales 目录但没写 default_locale，Chrome 直接拒绝加载
const hasLocales = fs.existsSync(path.join(EXT, '_locales'))
if (hasLocales) {
  ok(!!manifest.default_locale, '存在 _locales/ 时必须声明 default_locale')
} else {
  ok(true, '没有 _locales/，无需 default_locale（本次报错的根因已消除）')
}

// manifest 引用的文件必须真实存在，否则 Chrome 报 "Could not load ..."
const refs = []
if (manifest.background?.service_worker) refs.push(manifest.background.service_worker)
for (const cs of manifest.content_scripts || []) {
  for (const f of [...(cs.js || []), ...(cs.css || [])]) refs.push(f)
}
if (manifest.action?.default_popup) refs.push(manifest.action.default_popup)
for (const v of Object.values(manifest.icons || {})) refs.push(v)
for (const v of Object.values(manifest.action?.default_icon || {})) refs.push(v)

const missing = [...new Set(refs)].filter((f) => !fs.existsSync(path.join(EXT, f)))
ok(missing.length === 0, `manifest 引用的 ${new Set(refs).size} 个文件都存在`, missing.join(', '))

// 版本号与应用保持一致
const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
ok(manifest.version === pkgVersion, `插件版本与应用一致（${manifest.version} / ${pkgVersion}）`)

ok(
  /^\d+\.\d+\.\d+$/.test(manifest.version || ''),
  `版本号是 Chrome 接受的三段式（${manifest.version}）`
)

// 打包垃圾会让 Chrome 提示"清单文件缺失"一类的莫名错误
const junk = fs.readdirSync(EXT).filter((f) => f === '__MACOSX' || f === '.DS_Store' || f.startsWith('._'))
ok(junk.length === 0, '目录里没有 __MACOSX / .DS_Store 等打包垃圾', junk.join(', '))

// 内容脚本要能进普通网页，否则视频页上永远不会出现按钮
const csMain = (manifest.content_scripts || [])[0] || {}
const matches = csMain.matches || []
ok(
  matches.some((m) => m.startsWith('http')),
  `内容脚本匹配 http/https 页面（${matches.join(' ')}）`
)

// popup 用 chrome.tabs.query 读当前页地址，需要 tabs 或 activeTab
const perms = manifest.permissions || []
const popupSrc = fs.readFileSync(path.join(EXT, 'popup.js'), 'utf8')
const needsTabs = /chrome\.tabs\.query/.test(popupSrc)
ok(
  !needsTabs || perms.includes('tabs') || perms.includes('activeTab'),
  `popup 读标签页地址有对应权限（${perms.join(', ') || '无'}）`,
  needsTabs ? 'chrome.tabs.query 读 url 需要 tabs 或 activeTab' : ''
)

// 图标尺寸必须与声明一致，否则 Chrome 报警告甚至拒绝
function pngSize(file) {
  const b = fs.readFileSync(file)
  if (b.length < 24 || b.toString('ascii', 12, 16) !== 'IHDR') return null
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }
}
let iconBad = []
for (const [size, file] of Object.entries(manifest.icons || {})) {
  const p = path.join(EXT, file)
  if (!fs.existsSync(p)) {
    iconBad.push(`${file} 缺失`)
    continue
  }
  const s = pngSize(p)
  if (!s) iconBad.push(`${file} 不是 PNG`)
  else if (s.w !== Number(size) || s.h !== Number(size)) iconBad.push(`${file} 声明 ${size} 实际 ${s.w}x${s.h}`)
}
ok(iconBad.length === 0, '图标实际尺寸与声明一致', iconBad.join('; '))

/* ======================= 2. background 消息协议 ======================= */
group('2. background 消息协议')

function loadBackground() {
  const code = fs.readFileSync(path.join(EXT, 'background.js'), 'utf8')
  const calls = { created: [], onMessage: null }
  const chrome = {
    runtime: {
      onMessage: { addListener: (fn) => (calls.onMessage = fn) },
      onInstalled: { addListener: () => {} },
      getURL: (p) => `chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/${p}`
    },
    tabs: {
      create: (opts, cb) => {
        calls.created.push(opts)
        cb({ id: 7 })
      }
    },
    storage: {
      local: {
        get: (def, cb) => cb(def),
        set: () => {}
      }
    }
  }
  const ctx = { chrome, console, URL, encodeURIComponent, String, Number, setTimeout, clearTimeout }
  vm.createContext(ctx)
  vm.runInContext(code, ctx)
  return calls
}

function send(bg, msg) {
  return new Promise((resolve) => {
    let settled = false
    const res = (v) => {
      if (!settled) {
        settled = true
        resolve(v)
      }
    }
    bg.onMessage(msg, {}, res)
    setTimeout(() => res(undefined), 300)
  })
}

;(async () => {
  const bg = loadBackground()
  ok(typeof bg.onMessage === 'function', '注册了 onMessage 监听')

  const good = await send(bg, {
    type: 'vs:parse',
    url: 'https://www.bilibili.com/video/BV1xx411c7mD?p=2&t=10',
    title: '测试 & 标题 #1'
  })
  ok(good && good.ok === true, '合法地址返回 ok:true')
  ok(bg.created.length === 1, '合法地址打开了一个中转页', `实际 ${bg.created.length}`)

  const launchUrl = bg.created[0]?.url || ''
  ok(launchUrl.startsWith('chrome-extension://'), '中转页在扩展内部打开（不受站点 CSP 影响）')
  ok(launchUrl.includes('launch.html'), '中转页是 launch.html')

  const u = new URL(launchUrl)
  ok(
    u.searchParams.get('u') === 'https://www.bilibili.com/video/BV1xx411c7mD?p=2&t=10',
    '目标地址被完整带过去（含查询串，未被截断）',
    u.searchParams.get('u')
  )
  ok(u.searchParams.get('t') === '测试 & 标题 #1', '标题被完整带过去（含 & 与中文）')

  bg.created.length = 0
  const bad = await send(bg, { type: 'vs:parse', url: 'javascript:alert(1)', title: 'x' })
  ok(bad && bad.ok === false, '非 http(s) 地址被拒绝')
  ok(bg.created.length === 0, '非法地址不打开中转页')

  bg.created.length = 0
  await send(bg, { type: 'other', url: 'https://a.com' })
  ok(bg.created.length === 0, '无关消息不触发中转页')

  /* ==================== 3. 与桌面端的链接契约 ==================== */
  group('3. 与桌面端的链接契约')

  // 与 launch.js 完全一致的拼接规则
  function buildLink(url, title) {
    return (
      'videoscope://parse?url=' +
      encodeURIComponent(url) +
      '&title=' +
      encodeURIComponent(title) +
      '&from=extension'
    )
  }

  const { parseDeepLink } = require('./.deeplink.cjs')

  const cases = [
    ['https://www.bilibili.com/video/BV1xx411c7mD', 'B站：一个视频'],
    ['https://www.douyin.com/video/7300000000000000000?modal_id=1', '抖音 & 测试'],
    ['https://youtu.be/dQw4w9WgXcQ', '含 # 号 & 百分号 100%'],
    ['https://www.xiaohongshu.com/explore/abc?xsec_token=AB#c', '小红书']
  ]
  let contractOk = 0
  for (const [url, title] of cases) {
    const parsed = parseDeepLink(buildLink(url, title))
    const good = parsed && parsed.url === url && parsed.title === title && parsed.from === 'extension'
    if (good) contractOk++
    else
      ok(false, `契约：${url.slice(0, 40)}…`, JSON.stringify(parsed))
  }
  ok(contractOk === cases.length, `${cases.length} 个真实站点的链接都能被桌面端正确解析`)

  /* ============ 4. 浏览器端到端（交给 Electron 脚本） ============ */
  group('4. 浏览器端到端')
  console.log('  ⏭ 由 tests/extension.e2e.cjs 负责（Electron 真实加载扩展）')
  console.log('    运行：npm run test:ext:e2e')

  /* ======================= 5. 真机唤起（可选） ======================= */
  if (LIVE) {
    group('5. 真机唤起桌面端（--live）')
    await liveTest()
  } else {
    group('5. 真机唤起桌面端')
    console.log('  ⏭ 跳过（加 --live 运行，会往队列加一条测试任务）')
  }

  finish()
})()

/* ============================== 工具 ============================== */

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}


async function liveTest() {
  const tasksPath = path.join(
    process.env.HOME,
    'Library/Application Support/video-analysis/data/tasks.json'
  )
  const readCount = () => {
    try {
      const d = JSON.parse(fs.readFileSync(tasksPath, 'utf8'))
      return Array.isArray(d) ? d.length : (d.tasks || []).length
    } catch {
      return -1
    }
  }

  const wasRunning = (() => {
    try {
      execFileSync('pgrep', ['-x', 'VideoScope'], { stdio: 'pipe' })
      return true
    } catch {
      return false
    }
  })()
  console.log(`  应用当前${wasRunning ? '正在运行' : '未运行，测试会启动它'}`)

  const before = readCount()
  const mark = `VS测试_${Date.now()}`
  const url = process.env.VS_TEST_URL || 'https://www.bilibili.com/video/BV1wc1jz2E4P'
  const link =
    'videoscope://parse?url=' + encodeURIComponent(url) + '&title=' + encodeURIComponent(mark)

  try {
    execFileSync('open', [link], { stdio: 'pipe' })
    ok(true, '系统接受了 videoscope:// 唤起请求（协议已注册）')
  } catch (e) {
    ok(false, '系统接受了 videoscope:// 唤起请求', e.message)
    return
  }

  let created = false
  for (let i = 0; i < 30; i++) {
    await sleep(400)
    const now = readCount()
    if (now > before) {
      created = true
      break
    }
  }
  ok(created, '桌面端收到链接并创建了解析任务')

  try {
    const raw = fs.readFileSync(tasksPath, 'utf8')
    ok(raw.includes(mark), '任务标题与插件传来的一致（说明 URL/标题解析无误）')
    ok(raw.includes('bilibili.com/video/') && raw.includes(mark), '任务里保存了正确的视频地址与标题')
  } catch {}
}

function finish() {
  console.log(`\n${'─'.repeat(52)}`)
  if (fail === 0) {
    console.log(`全部通过：${pass} 项`)
  } else {
    console.log(`通过 ${pass} 项，失败 ${fail} 项：`)
    for (const f of failures) console.log('  ✗', f)
    process.exitCode = 1
  }
}
