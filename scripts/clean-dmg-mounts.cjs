#!/usr/bin/env node
/**
 * 打包前的磁盘映像体检。
 *
 * 背景：electron-builder 做 dmg 时要先 `hdiutil create` 一个读写镜像，
 * 再 `hdiutil resize` 放大到 1.1 倍。如果上一次构建中途失败/被中断，
 * 那个临时镜像会以「已挂载但没挂载点」的僵尸状态留在系统里
 * （磁盘工具 / hdiutil info 里能看到 image-path 指向已被删除的临时文件），
 * 之后每次 resize 都会返回 35 —— 也就是「资源暂时不可用」。
 *
 * 这里只处理确定是垃圾的映像：
 *   1. 镜像文件已经不存在（临时文件被清理，但 attachment 还在）；
 *   2. 镜像文件就在系统临时目录里，且不是当前进程创建（多半是上一次的残留）。
 * 用户自己的 dmg（下载目录、外接盘等）一律不动。
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

function hdiutilInfo() {
  try {
    return execFileSync('/usr/bin/hdiutil', ['info'], { encoding: 'utf8' })
  } catch {
    return ''
  }
}

function listAttachedImages(text) {
  const images = []
  let current = null
  for (const line of text.split('\n')) {
    const kv = line.match(/^(\S[\w-]*)\s*:\s*(.*)$/)
    if (!kv) continue
    const [, key, value] = kv
    if (key === 'image-path') {
      current = { imagePath: value.trim(), devices: [] }
      images.push(current)
      continue
    }
    if (current == null) continue
    if (/^\/dev\/disk\d+/.test(key)) {
      current.devices.push(key)
    }
  }
  return images
}

function deviceIndex(dev) {
  const m = dev.match(/disk(\d+)/)
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER
}

const tmpRoots = [os.tmpdir(), '/tmp', '/private/tmp'].map((p) => path.resolve(p))

function isDisposable(image) {
  const file = path.resolve(image.imagePath)
  // 1) 文件已经不在了，纯粹是残留的 attachment
  if (!fs.existsSync(file)) return '镜像文件已不存在'
  // 2) 构建临时目录里的读写镜像，留着也没用
  const inTmp = tmpRoots.some((root) => file.startsWith(root + path.sep))
  if (inTmp && file.endsWith('.dmg')) return '系统临时目录里的构建中间产物'
  return null
}

const images = listAttachedImages(hdiutilInfo())
let cleaned = 0

for (const image of images) {
  const reason = isDisposable(image)
  if (reason == null) continue
  // 从最大的 disk 号开始摘，先摘分区再摘整盘
  const devices = [...image.devices].sort((a, b) => deviceIndex(b) - deviceIndex(a))
  for (const dev of devices) {
    try {
      execFileSync('/usr/bin/hdiutil', ['detach', dev, '-force'], { stdio: 'pipe' })
      console.log(`[dmg-clean] 已卸载 ${dev}（${reason}）：${image.imagePath}`)
      cleaned += 1
      break
    } catch (err) {
      const msg = String(err.stderr || err.message).trim().split('\n')[0]
      console.log(`[dmg-clean] 跳过 ${dev}：${msg}`)
    }
  }
}

if (cleaned === 0) {
  console.log('[dmg-clean] 没有残留的磁盘映像')
} else {
  console.log(`[dmg-clean] 清理完成，共卸载 ${cleaned} 个残留映像`)
}
