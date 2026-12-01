/**
 * 端到端自检：用临时 userData 跑一次真实的本地转写（ffmpeg → whisper → 排版 → 落盘）。
 * 运行：npm run e2e
 */
import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-e2e-'))
app.setPath('userData', tmp)
app.disableHardwareAcceleration()
app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu')

const FILE = process.env.E2E_FILE || '/tmp/vs-e2e.mp4'
const REAL_MODELS = process.env.E2E_MODELS || path.join(os.homedir(), 'Library/Application Support/video-analysis/data/models')

function fail(msg: string): never {
  console.error('FAIL:', msg)
  app.exit(1)
  throw new Error(msg)
}

app.whenReady().then(async () => {
  if (!fs.existsSync(FILE)) fail(`测试文件不存在：${FILE}`)
  console.log('userData:', tmp)

  // 模型目录软链到真实数据目录，省得为测试再下一份 1.6G
  fs.mkdirSync(path.join(tmp, 'data'), { recursive: true })
  if (fs.existsSync(REAL_MODELS)) {
    try {
      fs.symlinkSync(REAL_MODELS, path.join(tmp, 'data', 'models'), 'dir')
      console.log('模型目录:', REAL_MODELS)
    } catch (e: any) {
      console.log('模型软链失败:', e?.message)
    }
  } else {
    console.log('未找到模型目录:', REAL_MODELS)
  }

  const { tasks } = await import('../src/main/tasks')
  const { getTranscript } = await import('../src/main/transcripts')
  const { storageStats } = await import('../src/main/storage')
  const { getSettings } = await import('../src/main/settings')
  const s = getSettings()
  console.log('模型:', s.whisper.model, '语言:', s.whisper.languages.join('/'), '并行:', s.whisper.parallel)

  let done = false
  let failed: string | null = null
  tasks.setEmitter((e) => {
    if (e.type === 'task:log' && e.log) console.log(`  · ${e.log.text}`)
    if (e.type === 'task:update' && e.task) {
      if (e.task.status === 'done') done = true
      if (e.task.status === 'error') failed = e.task.error || '未知错误'
    }
  })

  const t0 = Date.now()
  const [task] = tasks.create([{ kind: 'local', source: FILE, title: '端到端测试' }])
  console.log('任务已创建:', task.id)

  const deadline = Date.now() + 8 * 60_000
  while (!done && !failed && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 800))
  }

  if (failed) fail(`任务失败：${failed}`)
  if (!done) fail('超时未完成')

  // 给封面留一点收尾时间（它在后台跑）
  await new Promise((r) => setTimeout(r, 2500))
  const final = tasks.get(task.id)
  if (!final?.transcriptId) fail('没有生成 transcriptId')
  const tr = getTranscript(final.transcriptId)
  if (!tr) fail('读不到文稿')

  const sec = Math.round((Date.now() - t0) / 1000)
  console.log('\n===== 结果 =====')
  console.log('耗时', sec, '秒 · 音频', Math.round(tr.durationSec), '秒 ·', (tr.durationSec / Math.max(1, sec)).toFixed(1) + '× 实时')
  console.log('段落', tr.paragraphs?.length, '句子', tr.sentences?.length, '原文片段', tr.segments.length)
  console.log('标点覆盖率', Math.round(((tr.text.match(/[，。！？]/g) || []).length / Math.max(1, tr.words)) * 100) + '%')
  console.log('\n--- 排版结果 ---')
  console.log(tr.text)
  console.log('\n--- 首帧海报 ---')
  console.log(final.poster && fs.existsSync(final.poster) ? `${final.poster} (${fs.statSync(final.poster).size} bytes)` : '未生成')
  console.log('\n--- 存储体检 ---')
  const st = storageStats()
  console.log(st.entries.map((e) => `${e.label}: ${(e.bytes / 1024).toFixed(0)} KB [${e.kind}]`).join('\n'))

  const checks: [string, boolean][] = [
    ['文稿非空', tr.text.length > 20],
    ['有段落结构', (tr.paragraphs?.length || 0) >= 1],
    ['至少 2 句', (tr.sentences?.length || 0) >= 2],
    ['句末有标点', /[。！？]$/.test(tr.text.trim())],
    ['封面已生成', !!final.poster && fs.existsSync(final.poster)],
    ['临时音频已清理', !fs.existsSync(path.join(tmp, 'cache', 'tasks', task.id, 'audio.wav'))],
    ['存储体检有核心项', st.entries.some((e) => e.kind === 'core')]
  ]
  console.log('\n--- 断言 ---')
  for (const [name, ok] of checks) console.log(ok ? '✓' : '✗', name)
  if (checks.some(([, ok]) => !ok)) fail('有断言未通过')

  console.log('\n全部通过。')
  fs.rmSync(tmp, { recursive: true, force: true })
  app.exit(0)
})
