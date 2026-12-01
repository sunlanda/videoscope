/**
 * 在 macOS 上交叉打 Windows 包时，electron-builder 默认用 wine + rcedit 改写 exe
 * 的图标和版本信息；新版 macOS 上 wine 4.0.1 会超时失败。
 * 这里改用纯 JS 的 resedit 直接改 PE 资源：不需要 wine，图标与版本号照样正确。
 *
 * 配合 electron-builder.yml 里的 win.signAndEditExecutable: false 使用。
 */
const fs = require('node:fs')
const path = require('node:path')

const STRINGS = {
  FileDescription: 'VideoScope — 本地音视频文稿解析与 IP 知识库',
  ProductName: 'VideoScope',
  CompanyName: 'landa',
  LegalCopyright: 'Copyright © 2026 landa',
  OriginalFilename: 'VideoScope.exe'
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return

  const ResEdit = require('resedit')
  const exePath = path.join(context.appOutDir, 'VideoScope.exe')
  if (!fs.existsSync(exePath)) {
    console.warn('[after-pack] 找不到 exe，跳过资源写入：', exePath)
    return
  }

  const version = context.packager.appInfo.version || '1.0.2'
  const [major = 1, minor = 0, patch = 2] = String(version).split('.').map((n) => parseInt(n, 10) || 0)

  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true })
  const res = ResEdit.NtExecutableResource.from(exe)

  // 1) 图标：替换已有的图标组，保持组 id / 语言不变
  const icoPath = path.join(context.packager.projectDir, 'release', '.icon-ico', 'icon.ico')
  if (fs.existsSync(icoPath)) {
    const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath))
    const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)
    const icons = ico.icons.map((i) => i.data)
    if (groups.length) {
      for (const g of groups) {
        ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, icons)
      }
    } else {
      ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, icons)
    }
    console.log(`[after-pack] 图标已写入 ${path.basename(context.appOutDir)}`)
  }

  // 2) 版本信息
  const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries)
  if (viList.length) {
    const vi = viList[0]
    vi.setFileVersion(major, minor, patch, 0)
    vi.setProductVersion(major, minor, patch, 0)
    const langs = vi.getAllLanguagesForStringValues()
    const targets = langs.length ? langs : [{ lang: 1033, codepage: 1200 }]
    for (const lang of targets) {
      try {
        vi.setStringValues(lang, STRINGS)
      } catch {
        /* 某个语言表写不进去不影响其他 */
      }
    }
    vi.outputToResourceEntries(res.entries)
    console.log(`[after-pack] 版本信息已写入 ${version}`)
  }

  res.outputResource(exe)
  fs.writeFileSync(exePath, Buffer.from(exe.generate()))
}
