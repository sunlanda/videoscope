#!/usr/bin/env node
/**
 * 把 chrome-extension/ 打成 resources/videoscope-extension.zip，
 * 随应用一起分发；侧栏「浏览器插件」按钮点开就是保存这个文件。
 *
 * 用固定文件名（不带版本号）是为了让应用里读取的路径稳定，
 * 用户看到的名字由主进程在保存时拼上当前版本。
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'chrome-extension')
const OUT_DIR = path.join(ROOT, 'resources')
const OUT = path.join(OUT_DIR, 'videoscope-extension.zip')

const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'))

if (!fs.existsSync(SRC)) {
  console.error('找不到 chrome-extension 目录')
  process.exit(1)
}

fs.mkdirSync(OUT_DIR, { recursive: true })
if (fs.existsSync(OUT)) fs.unlinkSync(OUT)

// 先删旧包再打包；zip 在 macOS / Linux / WSL 都是标配，
// Windows 原生环境退回 PowerShell 的 Compress-Archive
try {
  execFileSync(
    'zip',
    ['-r', '-q', OUT, '.', '-x', '*.DS_Store', '-x', '__MACOSX/*', '-x', '*.md'],
    { cwd: SRC, stdio: 'inherit' }
  )
} catch (e) {
  if (process.platform !== 'win32') throw e
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Compress-Archive -Path '${SRC}\\*' -DestinationPath '${OUT}' -Force`
    ],
    { stdio: 'inherit' }
  )
}

const size = fs.statSync(OUT).size
console.log(`[extension] 打包完成 v${manifest.version} → resources/videoscope-extension.zip (${(size / 1024).toFixed(0)} KB)`)
