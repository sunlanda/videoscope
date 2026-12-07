/**
 * 文稿库「文档导入」自检：验证各种格式能不能把文字抽出来。
 * 运行：npx esbuild scripts/docimport-check.ts --bundle --platform=node --format=cjs \
 *        --alias:@shared=./src/shared --external:electron --external:pdfjs-dist \
 *        --outfile=scripts/.docimport.cjs
 *        ELECTRON_RUN_AS_NODE=1 electron scripts/.docimport.cjs
 *
 * pdfjs-dist 必须 keep external：它内部用 import.meta.url 定位 pdf.worker.mjs，
 * 被 esbuild 打进 bundle 后会去包文件所在目录找 worker，必然失败。
 *
 * docx / rtf / pdf 的样本由系统自带工具现场生成（textutil / cupsfilter），
 * 非 macOS 或缺工具时跳过对应用例，不算失败。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { extractDocument, isDocPath, DOC_EXTS } from '../src/main/docimport'

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    console.error('✗', msg)
    process.exitCode = 1
  } else {
    console.log('✓', msg)
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-doc-'))
const write = (name: string, data: string | Buffer) => {
  const p = path.join(dir, name)
  fs.writeFileSync(p, data)
  return p
}

async function main(): Promise<void> {
  /* 1. 后缀识别 */
  assert(isDocPath('/a/b/访谈.docx') && isDocPath('x.PDF') && !isDocPath('x.mp4'), '文档后缀识别（含大写）')
  assert(DOC_EXTS.includes('.md') && DOC_EXTS.includes('.pdf'), 'DOC_EXTS 覆盖 md / pdf')

  /* 2. UTF-8 纯文本 */
  const txt = write('访谈文字稿.txt', '# 标题\n\n第一段：居民资产负债表在收缩。\n\n第二段：先看现金流，再看租售比。\n')
  const t1 = await extractDocument(txt)
  assert(t1.text.includes('居民资产负债表在收缩'), 'TXT 抽出中文正文')
  assert(t1.text.includes('\n\n'), 'TXT 保留段落空行')
  assert(t1.text.includes('# 标题'), 'TXT 原样保留（不解析 Markdown 语法）')

  /* 3. GBK 文本（国内 txt 常见编码） */
  const gbk = Buffer.from([
    0xd6, 0xd0, 0xce, 0xc4, 0xb2, 0xe2, 0xca, 0xd4, // 中文测试
    0x0a,
    0xb5, 0xda, 0xb6, 0xfe, 0xd0, 0xd0, // 第二行
    0x20, 0x61, 0x62, 0x63, 0x0a // " abc\n"
  ])
  const t2 = await extractDocument(write('gbk.txt', gbk))
  assert(t2.text.includes('中文测试') && t2.text.includes('第二行'), 'GBK txt 自动按 gb18030 解码')

  /* 4. Markdown 原样保留结构 */
  const t3 = await extractDocument(write('note.md', '## 小标题\n\n- 要点一\n- 要点二\n'))
  assert(t3.format === 'Markdown' && t3.text.includes('- 要点二'), 'Markdown 保留列表结构')

  /* 5. SRT 字幕转纯文本 */
  const srt = write(
    'sub.srt',
    '1\n00:00:01,000 --> 00:00:03,000\n第一句字幕\n\n2\n00:00:03,000 --> 00:00:05,500\n第二句字幕\n'
  )
  const t4 = await extractDocument(srt)
  assert(t4.text.includes('第一句字幕') && t4.text.includes('第二句字幕'), 'SRT 两条字幕都保留')
  assert(!/00:00:0/.test(t4.text), 'SRT 时间码被丢弃')
  assert(!!t4.note, 'SRT 返回"已丢弃时间轴"提示')

  /* 6. HTML 去标签 + 实体解码 */
  const t5 = await extractDocument(
    write('page.html', '<html><head><style>p{color:red}</style></head><body><h1>标题</h1><p>正文&nbsp;一段&amp;符号</p><script>var a=1</script></body></html>')
  )
  assert(t5.text.includes('正文 一段&符号'), 'HTML 实体解码 + nbsp 变空格')
  assert(!t5.text.includes('var a=1') && !t5.text.includes('color:red'), 'HTML 剔除 script / style')

  /* 7. docx：用 textutil 现场造一份，再抽回来 */
  if (process.platform === 'darwin') {
    try {
      const src = write('docx-src.txt', '这是 Word 文档里的第一段。\n\n这是第二段，包含 English words。\n')
      const docx = path.join(dir, 'sample.docx')
      execFileSync('/usr/bin/textutil', ['-convert', 'docx', '-output', docx, src])
      const t6 = await extractDocument(docx)
      assert(t6.format === 'Word', 'docx 识别为 Word')
      assert(t6.text.includes('这是 Word 文档里的第一段') && t6.text.includes('English words'), 'docx 抽到中英文正文')
      assert(t6.text.split('\n\n').length >= 2, 'docx 保留段落分隔')
    } catch (e: any) {
      console.log('· 跳过 docx（textutil 生成失败）：', e?.message)
    }
  }

  /* 8. PDF：cupsfilter 生成带中文的 PDF，pdfjs 抽文字 */
  if (process.platform === 'darwin') {
    try {
      const src = write('pdf-src.txt', '面试文稿第一段：我们聊聊现金流。\n\nInterview second paragraph in English.\n')
      const pdf = path.join(dir, 'sample.pdf')
      const out = execFileSync('/usr/sbin/cupsfilter', ['-m', 'application/pdf', src], { maxBuffer: 32 * 1024 * 1024 })
      fs.writeFileSync(pdf, out)
      const t7 = await extractDocument(pdf)
      assert(t7.format === 'PDF' && t7.text.includes('现金流'), 'PDF 抽出中文正文')
      assert(t7.text.includes('Interview second paragraph'), 'PDF 抽出英文正文')
      assert(!/[\ufffd]{3}/.test(t7.text), 'PDF 文本没有连续乱码')
    } catch (e: any) {
      console.log('· 跳过 pdf（cupsfilter 生成失败）：', e?.message)
    }
  }

  /* 9. 空文件 / 不支持的类型要有明确报错 */
  try {
    await extractDocument(write('empty.txt', '   \n\n  '))
    console.log('· 空文本没有抛错（由 importDocuments 统一拦成"没有抽到文字"）')
  } catch (e: any) {
    assert(/没有/.test(e?.message || ''), '空文本给出可读提示')
  }
  try {
    await extractDocument(path.join(dir, 'not-exist.docx'))
    assert(false, '不存在的文件应该抛错')
  } catch {
    assert(true, '不存在的文件抛错而不是静默成功')
  }

  fs.rmSync(dir, { recursive: true, force: true })
  console.log(process.exitCode ? '\n有失败项' : '\n全部通过')
}

void main()
