import { useEffect, useMemo, useState } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import {
  CheckCircle2,
  Check,
  Cpu,
  Download,
  Eraser,
  FolderOpen,
  Gauge,
  Globe2,
  HardDrive,
  Info,
  Package,
  Palette,
  Radar,
  RefreshCw,
  Save,
  Sliders,
  Sparkles,
  Terminal,
  X,
  XCircle,
  Zap
} from 'lucide-react'
import type { AppSettings, DownloadDirInfo, DownloadQuality, ModelDownloadState, StorageReport, ThemeName } from '@shared/types'
import { api, isDesktop } from '../lib/api'
import { useApp } from '../lib/store'
import { fmtBytes } from '../lib/utils'
import { Badge, Button, Field, Input, ProgressBar, Select, ToggleRow, Tooltip } from '../components/ui'

const THEMES: { key: ThemeName; label: string; color: string }[] = [
  { key: 'light', label: '白色', color: 'linear-gradient(140deg,#ffffff,#dfe5f3)' },
  { key: 'dark', label: '黑色', color: 'linear-gradient(140deg,#2a2f3a,#0d1016)' },
  { key: 'pink', label: '粉色', color: 'linear-gradient(140deg,#ffd7e4,#f06a97)' }
]

const MODELS = [
  { name: 'tiny', label: 'tiny · 75 MB', desc: '最快' },
  { name: 'base', label: 'base · 142 MB', desc: '快速试听' },
  { name: 'small', label: 'small · 466 MB', desc: '日常推荐' },
  { name: 'medium', label: 'medium · 1.5 GB', desc: '长访谈' },
  { name: 'large-v3-turbo', label: 'large-v3-turbo · 1.6 GB', desc: '质量/速度最佳' },
  { name: 'large-v3', label: 'large-v3 · 3.1 GB', desc: '最高质量' }
]

const QUALITIES: { value: DownloadQuality; label: string; desc: string }[] = [
  { value: 'audio', label: '仅音轨 · 最低（默认）', desc: '只下最省流量的音频' },
  { value: 'lowest', label: '最低画质 · ≤360p', desc: '要看画面时用' },
  { value: 'medium', label: '中等画质 · ≤720p', desc: '体积与清晰度平衡' },
  { value: 'highest', label: '最高画质', desc: '最慢、最占磁盘' }
]

const LANGS = [
  { value: 'zh', label: '普通话' },
  { value: 'yue', label: '粤语' },
  { value: 'en', label: '英文' }
]

export default function SettingsPage() {
  const settings = useApp((s) => s.settings)
  const saveSettings = useApp((s) => s.saveSettings)
  const setTheme = useApp((s) => s.setTheme)
  const engines = useApp((s) => s.engines)
  const probe = useApp((s) => s.probe)
  const toast = useApp((s) => s.toast)

  const [draft, setDraft] = useState<AppSettings>(settings)
  const [models, setModels] = useState<ModelDownloadState[]>([])
  const [info, setInfo] = useState<{ version: string; dataDir: string; electron: string; node: string } | null>(null)
  const [proping, setProping] = useState(false)
  const [storage, setStorage] = useState<StorageReport | null>(null)
  const [cleaning, setCleaning] = useState(false)
  /** 在线下载落盘目录：dir 为当前生效目录，custom 表示用户是否自定义 */
  const [dlDir, setDlDir] = useState<DownloadDirInfo | null>(null)

  /** 向量 / 问答两套接口的探测与测试状态 */
  const [chatModels, setChatModels] = useState<string[]>([])
  const [embedModels, setEmbedModels] = useState<string[]>([])
  const [probing, setProbing] = useState<'chat' | 'embed' | null>(null)
  const [testing, setTesting] = useState<'chat' | 'embed' | null>(null)
  const [testResult, setTestResult] = useState<{ kind: 'chat' | 'embed'; ok: boolean; text: string } | null>(null)

  useEffect(() => setDraft(settings), [settings])

  useEffect(() => {
    void api.models.list().then(setModels)
    void api.app.info().then(setInfo)
    void api.app.storage().then(setStorage)
    void api.app.downloadDir().then(setDlDir)
    const off = api.models.onProgress((s) => {
      setModels((list) => {
        const next = list.filter((m) => m.name !== s.name)
        return [...next, s].sort((a, b) => MODELS.findIndex((m) => m.name === a.name) - MODELS.findIndex((m) => m.name === b.name))
      })
    })
    return off
  }, [])

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(settings), [draft, settings])

  /** 依赖体检：3 项核心必备 + 2 项可选增强，用分数直观展示已具备多少 */
  const coreDeps = [
    { label: '媒体处理', ok: !!(engines?.ffmpeg.ok && engines?.ffprobe.ok) },
    { label: '语音引擎', ok: !!(engines?.whispercpp.ok || engines?.fasterwhisper.ok) },
    { label: 'Whisper 模型', ok: (engines?.models?.length || 0) > 0 }
  ]
  const optionalDeps = [
    { label: 'yt-dlp', ok: !!engines?.ytdlp.ok },
    { label: 'Ollama', ok: !!engines?.ollama.ok }
  ]
  const coreReady = coreDeps.filter((d) => d.ok).length
  const allReady = coreReady + optionalDeps.filter((d) => d.ok).length

  const upd = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) =>
    setDraft((d) => ({ ...d, [key]: value }))

  const updSub = (key: 'whisper' | 'online' | 'rag' | 'llm', patch: Record<string, unknown>) =>
    setDraft((d) => ({ ...d, [key]: { ...(d[key] as object), ...patch } }))

  /** 探测模型列表：拿到后自动选一个，向量优先挑 embedding 专用模型 */
  const probeModels = async (kind: 'chat' | 'embed') => {
    setProbing(kind)
    setTestResult(null)
    try {
      const r =
        kind === 'chat'
          ? await api.llm.listModels({ baseUrl: draft.llm.baseUrl, apiKey: draft.llm.apiKey })
          : await api.llm.listModels({ baseUrl: draft.rag.embedBase, apiKey: draft.rag.embedKey })
      if (!r.ok) {
        toast(r.error || '探测失败，检查接口地址与 Key', 'error')
        return
      }
      if (kind === 'chat') {
        setChatModels(r.models)
        if (!r.models.includes(draft.llm.model)) updSub('llm', { model: r.models[0] })
      } else {
        setEmbedModels(r.models)
        const preferred = r.models.find((m) => /embed|bge|nomic|gte|m3e/i.test(m)) || r.models[0]
        if (!r.models.includes(draft.rag.embedModel)) updSub('rag', { embedModel: preferred })
      }
      toast(`拿到 ${r.models.length} 个模型，已自动选好`, 'ok')
    } finally {
      setProbing(null)
    }
  }

  /** 用当前草稿值真实调用一次，确认地址、Key、模型三者都对 */
  const runTest = async (kind: 'chat' | 'embed') => {
    setTesting(kind)
    setTestResult(null)
    try {
      const r =
        kind === 'chat'
          ? await api.llm.testChat({ baseUrl: draft.llm.baseUrl, apiKey: draft.llm.apiKey, model: draft.llm.model })
          : await api.llm.testEmbed({ baseUrl: draft.rag.embedBase, apiKey: draft.rag.embedKey, model: draft.rag.embedModel })
      setTestResult({
        kind,
        ok: r.ok,
        text: r.ok
          ? `调用成功 · ${r.latencyMs ?? 0}ms${r.detail ? ` · ${r.detail}` : ''}`
          : r.error || '调用失败'
      })
    } catch (e) {
      setTestResult({ kind, ok: false, text: String((e as { message?: string })?.message || e) })
    } finally {
      setTesting(null)
    }
  }

  /** 多语支持：勾选一种就锁定该语种，勾多种交给模型自动判别 */
  const toggleLang = (code: string) => {
    const cur = draft.whisper.languages?.length
      ? draft.whisper.languages
      : [draft.whisper.language].filter(Boolean)
    const next = cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code]
    updSub('whisper', { languages: next.length ? next : ['zh'] })
  }

  const doClean = async () => {
    setCleaning(true)
    try {
      const r = await api.app.cleanCache()
      setStorage(await api.app.storage())
      toast(`已清理 ${fmtBytes(r.freed)} 临时文件`, 'ok')
    } finally {
      setCleaning(false)
    }
  }

  const save = async () => {
    await saveSettings(draft)
    toast('设置已保存', 'ok')
    void api.app.downloadDir().then(setDlDir)
    setProping(true)
    await probe(true)
    setProping(false)
  }

  const pickDir = async (key: 'outputDir' | 'dataDir') => {
    const p = await api.dialog.pickDir()
    if (p) upd(key, p)
  }

  /** 在线下载目录：选完先写进草稿，点保存才生效 */
  const pickDownloadDir = async () => {
    const p = await api.dialog.pickDir()
    if (p) updSub('online', { downloadDir: p })
  }

  const pickFile = async (kind: 'ffmpeg' | 'cli' | 'ytdlp' | 'cookie') => {
    const filters =
      kind === 'cookie'
        ? [{ name: 'cookies.txt', extensions: ['txt'] }]
        : [{ name: '可执行文件', extensions: ['*'] }]
    const p = await api.dialog.pickFile('选择文件', filters)
    if (!p) return
    if (kind === 'ffmpeg') upd('ffmpegPath', p)
    if (kind === 'cli') updSub('whisper', { cliPath: p })
    if (kind === 'ytdlp') updSub('online', { ytdlpPath: p })
    if (kind === 'cookie') updSub('online', { cookieFile: p })
  }

  const download = async (name: string) => {
    toast(`开始下载 ${name} 模型…`, 'info')
    const r = await api.models.download(name)
    if (r.ok) {
      toast(`${name} 模型已就绪`, 'ok')
      setModels(await api.models.list())
      void probe(true)
    } else toast(r.error || '下载失败', 'error')
  }

  const engineRow = (label: string, ok: boolean, detail?: string, version?: string) => (
    <div className="row" style={{ justifyContent: 'space-between', padding: '7px 0', gap: 12 }}>
      <div className="row" style={{ gap: 8, minWidth: 0 }}>
        <span className={`status-dot-sm ${ok ? 'ok' : 'bad'}`} />
        <span style={{ fontSize: 12.5, fontWeight: 550 }}>{label}</span>
      </div>
      <span className="hint ellipsis" style={{ maxWidth: 380, textAlign: 'right' }} title={detail}>
        {ok ? version || detail || '就绪' : detail || '未就绪'}
      </span>
    </div>
  )

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>设置</h1>
          <p>所有配置保存在本机。改动引擎与路径后建议保存一次，自动重新探测。</p>
        </div>
        <div className="head-actions">
          {dirty && <Badge tone="warn">有未保存更改</Badge>}
          <Button
            variant="ghost"
            icon={<RefreshCw size={14} />}
            loading={proping}
            onClick={async () => {
              setProping(true)
              await probe(true)
              setProping(false)
              toast('已重新探测引擎', 'info')
            }}
          >
            重新探测
          </Button>
          <Button variant="primary" icon={<Save size={14} />} onClick={save} disabled={!dirty}>
            保存设置
          </Button>
        </div>
      </header>

      <Tabs.Root defaultValue="general" orientation="vertical">
        <div className="settings-grid">
          <Tabs.List className="set-tabs">
            {[
              { v: 'general', label: '通用与外观', icon: <Palette size={14} /> },
              { v: 'asr', label: '语音识别', icon: <Cpu size={14} /> },
              { v: 'online', label: '在线抓取', icon: <Globe2 size={14} /> },
              { v: 'rag', label: '向量与问答', icon: <Sparkles size={14} /> },
              { v: 'about', label: '运行环境', icon: <Info size={14} /> }
            ].map((t) => (
              <Tabs.Trigger key={t.v} value={t.v} className="set-tab">
                {t.icon}
                {t.label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>

          <div>
            {/* ------------------------------ 通用 ------------------------------ */}
            <Tabs.Content value="general" className="fade-in">
              <div className="form-block">
                <div className="form-block-head">
                  <Palette size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>外观主题</h3>
                    <p>三套配色，随时切换，立即生效并自动保存</p>
                  </div>
                </div>
                <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                  {THEMES.map((t) => {
                    const on = settings.theme === t.key
                    return (
                      <button
                        key={t.key}
                        onClick={() => setTheme(t.key)}
                        style={{
                          cursor: 'pointer',
                          border: `1.5px solid ${on ? 'var(--accent)' : 'var(--border)'}`,
                          background: 'var(--panel-2)',
                          borderRadius: 12,
                          padding: 10,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          minWidth: 128,
                          boxShadow: on ? '0 0 0 3px var(--accent-soft)' : 'none'
                        }}
                      >
                        <span style={{ width: 30, height: 30, borderRadius: 9, background: t.color, boxShadow: 'inset 0 0 0 1px rgba(0,0,0,.12)' }} />
                        <span style={{ fontSize: 12.5, fontWeight: 600 }}>{t.label}</span>
                        {on && <Check size={13} style={{ marginLeft: 'auto', color: 'var(--accent)' }} />}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="form-block">
                <div className="form-block-head">
                  <Gauge size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>任务与存储</h3>
                    <p>并发太高会抢 CPU；识别本身已经多线程</p>
                  </div>
                </div>
                <div className="setting-row">
                  <Field label="并发任务数" hint="建议 1~2（语音识别是 CPU 密集型）">
                    <Select
                      value={String(draft.concurrency)}
                      onChange={(v) => upd('concurrency', Number(v))}
                      options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n} 个任务` }))}
                    />
                  </Field>
                  <Field label="导出目录" hint="留空则导出到数据目录/exports">
                    <div className="row">
                      <Input value={draft.outputDir} onChange={(e) => upd('outputDir', e.target.value)} placeholder="默认：数据目录/exports" />
                      <Button size="sm" icon={<FolderOpen size={13} />} onClick={() => void pickDir('outputDir')} />
                    </div>
                  </Field>
                </div>
                <div className="mt14">
                  <ToggleRow
                    title="保留下载的音频"
                    desc={
                      draft.online.downloadDir.trim()
                        ? '自定义下载目录已生效，文件直接留在那里，不受这个开关影响'
                        : '关闭后，任务完成会清理临时目录，节省磁盘'
                    }
                    checked={draft.keepAudio}
                    onChange={(v) => upd('keepAudio', v)}
                  />
                </div>
              </div>

              <div className="form-block">
                <div className="form-block-head">
                  <HardDrive size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>数据目录</h3>
                    <p>文稿、索引、模型都放在这里；换目录后重启生效</p>
                  </div>
                </div>
                <Field label="路径" hint={isDesktop ? `当前：${info?.dataDir || draft.dataDir}` : '浏览器预览模式下不可用'}>
                  <div className="row">
                    <Input value={draft.dataDir} onChange={(e) => upd('dataDir', e.target.value)} />
                    <Button size="sm" icon={<FolderOpen size={13} />} onClick={() => void pickDir('dataDir')} />
                  </div>
                </Field>

                {storage && (
                  <>
                    <div className="storage-head">
                      <div>
                        <div className="storage-total">{fmtBytes(storage.totalBytes)}</div>
                        <div className="hint">
                          {storage.entries.filter((e) => e.kind === 'core').length} 项必备 ·{' '}
                          {storage.entries.filter((e) => e.kind !== 'core').length} 项可选 / 可清理
                        </div>
                      </div>
                      <div className="row" style={{ gap: 8 }}>
                        <Button size="sm" variant="ghost" icon={<RefreshCw size={13} />} onClick={() => void api.app.storage().then(setStorage)}>
                          重新统计
                        </Button>
                        <Button size="sm" icon={<Eraser size={13} />} loading={cleaning} onClick={() => void doClean()}>
                          清理临时文件
                        </Button>
                      </div>
                    </div>

                    <div className="storage-list">
                      {storage.entries.map((e) => {
                        const pct = storage.totalBytes ? Math.max(2, Math.round((e.bytes / storage.totalBytes) * 100)) : 0
                        return (
                          <div className="storage-row" key={e.key}>
                            <div className="storage-line">
                              <span className="storage-label">{e.label}</span>
                              <Badge tone={e.kind === 'core' ? 'ok' : e.kind === 'temp' ? 'warn' : undefined}>
                                {e.kind === 'core' ? '必备' : e.kind === 'temp' ? '可清理' : '可选'}
                              </Badge>
                              <span className="storage-size mono">{fmtBytes(e.bytes)}</span>
                            </div>
                            <div className="storage-bar">
                              <span style={{ width: `${pct}%` }} className={`fill ${e.kind}`} />
                            </div>
                            <div className="hint">{e.desc}</div>
                          </div>
                        )
                      })}
                    </div>
                  </>
                )}
              </div>

              <div className="form-block">
                <div className="form-block-head">
                  <Package size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>跑起来需要什么</h3>
                    <p>核心只有一个引擎 + 一个模型；其余都可以不装</p>
                  </div>
                </div>
                <div className="dep-list">
                  {(storage?.deps || []).map((d) => (
                    <div className="dep-row" key={d.name}>
                      <div className="dep-main">
                        <span className="dep-name">{d.name}</span>
                        <Badge tone={d.required ? 'accent' : undefined}>{d.required ? '必需' : '可选'}</Badge>
                        <span className="dep-size mono">{d.sizeLabel}</span>
                      </div>
                      <div className="hint">{d.note}</div>
                    </div>
                  ))}
                </div>
                <div className="hint mt10">
                  应用本身（Electron）约占 100 MB；模型是大头。只用本地转写的话，ffmpeg + whisper.cpp + 一个
                  small 模型（466 MB）就能跑起来。
                </div>
              </div>
            </Tabs.Content>

            {/* ------------------------------ 语音识别 ------------------------------ */}
            <Tabs.Content value="asr" className="fade-in">
              <div className="form-block">
                <div className="form-block-head">
                  <Cpu size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>识别引擎</h3>
                    <p>auto 会依次尝试 whisper.cpp → faster-whisper → 远程 API</p>
                  </div>
                </div>
                <div className="setting-row">
                  <Field label="引擎">
                    <Select
                      value={draft.whisper.engine}
                      onChange={(v) => updSub('whisper', { engine: v })}
                      options={[
                        { value: 'auto', label: '自动选择（推荐）' },
                        { value: 'whispercpp', label: 'whisper.cpp' },
                        { value: 'fasterwhisper', label: 'faster-whisper' },
                        { value: 'remote', label: '远程 ASR API' }
                      ]}
                    />
                  </Field>
                  <Field label="识别语言" hint="选中多种时由模型自动判别（适合普通话/粤语/英文混讲）">
                    <div className="lang-chips">
                      {LANGS.map((l) => {
                        const on = (draft.whisper.languages || []).includes(l.value)
                        return (
                          <button key={l.value} type="button" className={`lang-chip ${on ? 'on' : ''}`} onClick={() => toggleLang(l.value)}>
                            {on && <Check size={11} />}
                            {l.label}
                          </button>
                        )
                      })}
                    </div>
                  </Field>
                </div>
                <div className="setting-row mt14">
                  <Field label="whisper.cpp 可执行文件" hint={engines?.whispercpp.ok ? '已检测到' : engines?.whispercpp.error}>
                    <div className="row">
                      <Input
                        value={draft.whisper.cliPath}
                        onChange={(e) => updSub('whisper', { cliPath: e.target.value })}
                        placeholder="/opt/homebrew/bin/whisper-cli"
                      />
                      <Button size="sm" icon={<FolderOpen size={13} />} onClick={() => void pickFile('cli')} />
                    </div>
                  </Field>
                  <Field label="线程数" hint="0 = 自动（逻辑核数 - 2，通常最快）">
                    <Input
                      type="number"
                      value={draft.whisper.threads}
                      onChange={(e) => updSub('whisper', { threads: Number(e.target.value) })}
                    />
                  </Field>
                </div>
              </div>

              <div className="form-block">
                <div className="form-block-head">
                  <Zap size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>速度</h3>
                    <p>实测：8 核 MacBook 上 5 分钟音频约 35 秒，约 8× 实时</p>
                  </div>
                </div>
                <ToggleRow
                  title="快速解码（贪心）"
                  desc="beam=1 代替 beam=5，快 10~20%，口语访谈几乎看不出差别；正式发布建议关掉"
                  checked={draft.whisper.fast !== false}
                  onChange={(v) => updSub('whisper', { fast: v })}
                />
                <div className="mt10">
                  <ToggleRow
                    title="跳过静音（VAD）"
                    desc="长访谈里的停顿不再送进模型，通常再省 10~20%；首次使用会自动下载 864 KB 的 VAD 模型"
                    checked={draft.whisper.vad !== false}
                    onChange={(v) => updSub('whisper', { vad: v })}
                  />
                </div>
                <div className="setting-row mt14">
                  <Field label="并行分段" hint="macOS 走 Metal，多进程会抢 GPU，建议 0（自动=单进程）；Windows 可试 2~3">
                    <Input
                      type="number"
                      min={0}
                      max={6}
                      value={draft.whisper.parallel}
                      onChange={(e) => updSub('whisper', { parallel: Number(e.target.value) })}
                    />
                  </Field>
                  <div className="hint" style={{ alignSelf: 'flex-end', paddingBottom: 9, maxWidth: 320 }}>
                    同一时间只跑一个识别进程（下载仍可并发）——两个任务同时识别会让每个都慢一倍。
                  </div>
                </div>
              </div>

              <div className="form-block">
                <div className="form-block-head">
                  <Download size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>模型（ggml）</h3>
                    <p>下载到数据目录/models，whisper.cpp 直接使用</p>
                  </div>
                </div>
                <div className="col" style={{ gap: 8 }}>
                  {MODELS.map((m) => {
                    const st = models.find((x) => x.name === m.name)
                    const done = st?.status === 'done'
                    const running = st?.status === 'downloading'
                    const ratio = st && st.total > 0 ? st.received / st.total : 0
                    return (
                      <div key={m.name} className="list-item" style={{ cursor: 'default', padding: '10px 12px' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="row" style={{ gap: 8 }}>
                            <span style={{ fontSize: 13, fontWeight: 600 }}>{m.label}</span>
                            <span className="hint">{m.desc}</span>
                            {done && <Badge tone="ok">已下载</Badge>}
                          </div>
                          {running && (
                            <div className="mt6">
                              <div className="task-status-line" style={{ marginBottom: 4 }}>
                                <span className="hint">下载中…</span>
                                <span className="pct">
                                  {fmtBytes(st?.received || 0)} / {st?.total ? fmtBytes(st.total) : '—'}
                                </span>
                              </div>
                              <ProgressBar value={st?.total ? ratio : null} />
                            </div>
                          )}
                        </div>
                        <Button
                          size="sm"
                          variant={done ? 'ghost' : 'soft'}
                          disabled={done || running}
                          loading={running}
                          onClick={() => void download(m.name)}
                        >
                          {done ? '已就绪' : running ? '下载中' : '下载'}
                        </Button>
                      </div>
                    )
                  })}
                </div>
                <div className="hint mt10">
                  也可手动把 <span className="mono">ggml-*.bin</span> 放进数据目录的 models 文件夹。
                </div>
              </div>

              <div className="form-block">
                <div className="form-block-head">
                  <Terminal size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>备选引擎</h3>
                    <p>faster-whisper（Python）与远程 OpenAI 兼容 ASR</p>
                  </div>
                </div>
                <Field label="Python 路径（faster-whisper）" hint={engines?.fasterwhisper.ok ? '已安装 faster-whisper' : engines?.fasterwhisper.error}>
                  <Input
                    value={draft.whisper.pythonPath}
                    onChange={(e) => updSub('whisper', { pythonPath: e.target.value })}
                    placeholder="留空自动查找 python3"
                  />
                </Field>
                <div className="setting-row mt14">
                  <Field label="远程 ASR 地址">
                    <Input
                      value={draft.whisper.apiBase}
                      onChange={(e) => updSub('whisper', { apiBase: e.target.value })}
                      placeholder="https://api.openai.com/v1"
                    />
                  </Field>
                  <Field label="模型名">
                    <Input
                      value={draft.whisper.apiModel}
                      onChange={(e) => updSub('whisper', { apiModel: e.target.value })}
                      placeholder="whisper-1"
                    />
                  </Field>
                </div>
                <Field label="API Key" hint="长音频建议用本地引擎，远程接口通常有 25MB 限制" style={{ marginTop: 14 }}>
                  <Input
                    type="password"
                    value={draft.whisper.apiKey}
                    onChange={(e) => updSub('whisper', { apiKey: e.target.value })}
                    placeholder="sk-..."
                  />
                </Field>
              </div>
            </Tabs.Content>

            {/* ------------------------------ 在线抓取 ------------------------------ */}
            <Tabs.Content value="online" className="fade-in">
              <div className="form-block">
                <div className="form-block-head">
                  <Globe2 size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>yt-dlp</h3>
                    <p>视频解析与下载的核心。留空会自动探测 / 安装</p>
                  </div>
                </div>
                <Field label="可执行文件路径" hint={engines?.ytdlp.ok ? `已就绪：${engines.ytdlp.path}` : engines?.ytdlp.error}>
                  <div className="row">
                    <Input
                      value={draft.online.ytdlpPath}
                      onChange={(e) => updSub('online', { ytdlpPath: e.target.value })}
                      placeholder="留空自动查找（brew install yt-dlp）"
                    />
                    <Button size="sm" icon={<FolderOpen size={13} />} onClick={() => void pickFile('ytdlp')} />
                  </div>
                </Field>
                <div className="setting-row mt14">
                  <Field label="Cookie 文件" hint="B 站高码率 / 会员视频、抖音登录态需要">
                    <div className="row">
                      <Input
                        value={draft.online.cookieFile}
                        onChange={(e) => updSub('online', { cookieFile: e.target.value })}
                        placeholder="cookies.txt"
                      />
                      <Button size="sm" icon={<FolderOpen size={13} />} onClick={() => void pickFile('cookie')} />
                    </div>
                  </Field>
                  <Field label="或直接从浏览器读 Cookie" hint="读取本机浏览器的登录态，二选一">
                    <Select
                      value={draft.online.cookieBrowser || 'none'}
                      onChange={(v) => updSub('online', { cookieBrowser: v === 'none' ? '' : v })}
                      options={[
                        { value: 'none', label: '不使用' },
                        { value: 'chrome', label: 'Chrome' },
                        { value: 'safari', label: 'Safari' },
                        { value: 'edge', label: 'Edge' },
                        { value: 'firefox', label: 'Firefox' }
                      ]}
                    />
                  </Field>
                </div>
                <Field label="代理" hint="例如 http://127.0.0.1:7890，留空直连" style={{ marginTop: 14 }}>
                  <Input
                    value={draft.online.proxy}
                    onChange={(e) => updSub('online', { proxy: e.target.value })}
                    placeholder="留空直连"
                  />
                </Field>
                <div className="setting-row mt14">
                  <Field label="下载画质" hint="只做转写的话「仅音轨」最快；要看画面再调高">
                    <Select<DownloadQuality>
                      value={draft.online.downloadQuality}
                      onChange={(v) => updSub('online', { downloadQuality: v })}
                      options={QUALITIES.map((q) => ({ value: q.value, label: q.label, desc: q.desc }))}
                    />
                  </Field>
                  <Field label="合辑最大条数" hint="防止误贴一个大合集把磁盘打满">
                    <Input
                      type="number"
                      value={draft.online.maxItems}
                      onChange={(e) => updSub('online', { maxItems: Number(e.target.value) })}
                    />
                  </Field>
                </div>

                {/* 下载落盘位置：可自定义目录，留空则用临时缓存 */}
                <Field
                  label="下载位置"
                  style={{ marginTop: 14 }}
                  hint={
                    draft.online.downloadDir.trim()
                      ? '视频 / 音频直接下到这个文件夹，文件名用视频标题；转写结束后不会删除'
                      : '留空 = 下到临时缓存（cache/tasks 下每个任务一个子目录），转写完成后自动清理'
                  }
                >
                  <div className="row">
                    <Input
                      value={draft.online.downloadDir}
                      onChange={(e) => updSub('online', { downloadDir: e.target.value })}
                      placeholder={dlDir?.defaultDir || '默认：临时缓存'}
                      spellCheck={false}
                      style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}
                      title={draft.online.downloadDir || dlDir?.defaultDir}
                    />
                    <Button size="sm" icon={<FolderOpen size={13} />} onClick={() => void pickDownloadDir()}>
                      选择
                    </Button>
                    <Tooltip content="在访达 / 资源管理器中打开">
                      <span>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<FolderOpen size={13} />}
                          disabled={!(draft.online.downloadDir.trim() || dlDir?.dir)}
                          onClick={() => void api.shell.openPath(draft.online.downloadDir.trim() || dlDir?.dir || '')}
                        >
                          打开
                        </Button>
                      </span>
                    </Tooltip>
                    {!!draft.online.downloadDir.trim() && (
                      <Tooltip content="恢复默认（临时缓存）">
                        <span>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<X size={13} />}
                            onClick={() => updSub('online', { downloadDir: '' })}
                          />
                        </span>
                      </Tooltip>
                    )}
                  </div>
                </Field>
                <div className="mt14">
                  <ToggleRow
                    title="优先使用平台字幕"
                    desc="B 站 CC / YouTube 字幕质量通常比 ASR 好，且几乎瞬时完成"
                    checked={draft.online.preferSubtitle}
                    onChange={(v) => updSub('online', { preferSubtitle: v })}
                  />
                </div>
                <div className="mt10">
                  <ToggleRow
                    title="抓取视频封面"
                    desc="优先用平台封面，取不到时用视频首帧生成，显示在队列卡片左侧"
                    checked={draft.online.fetchThumbnail !== false}
                    onChange={(v) => updSub('online', { fetchThumbnail: v })}
                  />
                </div>
              </div>
            </Tabs.Content>

            {/* ------------------------------ 向量与问答 ------------------------------ */}
            <Tabs.Content value="rag" className="fade-in">
              {/* 顺序：先让问答能跑，再让检索更准 */}
              <div className="form-block">
                <div className="form-block-head">
                  <Sparkles size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>问答模型</h3>
                    <p>OpenAI 兼容协议，支持 DeepSeek / 通义 / Moonshot / Ollama / LM Studio</p>
                  </div>
                </div>
                <div className="setting-row">
                  <Field label="接口地址" hint="填到 /v1 为止，例如 https://api.deepseek.com/v1">
                    <div className="row">
                      <Input
                        value={draft.llm.baseUrl}
                        onChange={(e) => updSub('llm', { baseUrl: e.target.value })}
                        placeholder="https://api.openai.com/v1"
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Radar size={13} />}
                        loading={probing === 'chat'}
                        onClick={() => void probeModels('chat')}
                      >
                        探测
                      </Button>
                    </div>
                  </Field>
                  <Field
                    label="模型"
                    hint={
                      chatModels.length
                        ? `已拉到 ${chatModels.length} 个，可直接选`
                        : '先点左边「探测」，也可以直接手填'
                    }
                  >
                    <ModelSelect
                      value={draft.llm.model}
                      models={chatModels}
                      onChange={(v) => updSub('llm', { model: v })}
                      placeholder="gpt-4o-mini / qwen2.5:7b"
                    />
                  </Field>
                </div>
                <Field label="API Key" hint="本地 Ollama 可留空" style={{ marginTop: 14 }}>
                  <Input
                    type="password"
                    value={draft.llm.apiKey}
                    onChange={(e) => updSub('llm', { apiKey: e.target.value })}
                    placeholder="sk-..."
                  />
                </Field>
                <div className="setting-row mt14">
                  <Field label="温度" hint="0.2 更稳定、少发挥">
                    <Input
                      type="number"
                      step="0.1"
                      value={draft.llm.temperature}
                      onChange={(e) => updSub('llm', { temperature: Number(e.target.value) })}
                    />
                  </Field>
                  <Field label="最大输出 tokens">
                    <Input
                      type="number"
                      value={draft.llm.maxTokens}
                      onChange={(e) => updSub('llm', { maxTokens: Number(e.target.value) })}
                    />
                  </Field>
                </div>
                <div className="test-bar">
                  <Button
                    size="sm"
                    icon={<Zap size={13} />}
                    loading={testing === 'chat'}
                    onClick={() => void runTest('chat')}
                  >
                    测试连接
                  </Button>
                  {testResult?.kind === 'chat' && (
                    <span className={`test-note ${testResult.ok ? 'ok' : 'bad'}`}>
                      {testResult.ok ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                      {testResult.text}
                    </span>
                  )}
                </div>
              </div>

              <div className="form-block">
                <div className="form-block-head">
                  <Sliders size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>向量索引</h3>
                    <p>auto：本地 Ollama 可用就用语义向量，否则用内置哈希向量（零依赖）</p>
                  </div>
                </div>
                <div className="setting-row">
                  <Field label="向量来源">
                    <Select
                      value={draft.rag.embedProvider}
                      onChange={(v) => updSub('rag', { embedProvider: v })}
                      options={[
                        { value: 'auto', label: '自动' },
                        { value: 'hash', label: '内置（最快，无需模型）' },
                        { value: 'ollama', label: 'Ollama 本地' },
                        { value: 'openai', label: 'OpenAI 兼容 API' }
                      ]}
                    />
                  </Field>
                  <Field
                    label="向量模型"
                    hint={embedModels.length ? `已拉到 ${embedModels.length} 个` : '推荐 bge-m3 / nomic-embed-text'}
                  >
                    <ModelSelect
                      value={draft.rag.embedModel}
                      models={embedModels}
                      onChange={(v) => updSub('rag', { embedModel: v })}
                      placeholder="bge-m3 / nomic-embed-text"
                    />
                  </Field>
                </div>
                <div className="setting-row mt14">
                  <Field
                    label="接口地址"
                    hint={
                      engines?.ollama.ok
                        ? `Ollama 在线：${engines.ollama.models?.join(', ')}`
                        : engines?.ollama.error
                    }
                  >
                    <div className="row">
                      <Input
                        value={draft.rag.embedBase}
                        onChange={(e) => updSub('rag', { embedBase: e.target.value })}
                        placeholder="http://127.0.0.1:11434/v1"
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Radar size={13} />}
                        loading={probing === 'embed'}
                        onClick={() => void probeModels('embed')}
                      >
                        探测
                      </Button>
                    </div>
                  </Field>
                  <Field label="API Key">
                    <Input
                      type="password"
                      value={draft.rag.embedKey}
                      onChange={(e) => updSub('rag', { embedKey: e.target.value })}
                      placeholder="本地服务可留空"
                    />
                  </Field>
                </div>
                <div className="setting-row mt14">
                  <Field label="召回条数 TopK" hint="越大越全，但会稀释精度">
                    <Input
                      type="number"
                      value={draft.rag.topK}
                      onChange={(e) => updSub('rag', { topK: Number(e.target.value) })}
                    />
                  </Field>
                  <Field label="切块大小 / 重叠（字）">
                    <div className="row">
                      <Input
                        type="number"
                        value={draft.rag.chunkSize}
                        onChange={(e) => updSub('rag', { chunkSize: Number(e.target.value) })}
                      />
                      <Input
                        type="number"
                        value={draft.rag.chunkOverlap}
                        onChange={(e) => updSub('rag', { chunkOverlap: Number(e.target.value) })}
                      />
                    </div>
                  </Field>
                </div>
                <div className="test-bar">
                  <Button
                    size="sm"
                    icon={<Zap size={13} />}
                    loading={testing === 'embed'}
                    onClick={() => void runTest('embed')}
                  >
                    测试连接
                  </Button>
                  {testResult?.kind === 'embed' && (
                    <span className={`test-note ${testResult.ok ? 'ok' : 'bad'}`}>
                      {testResult.ok ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                      {testResult.text}
                    </span>
                  )}
                </div>
              </div>
            </Tabs.Content>

            {/* ------------------------------ 运行环境 ------------------------------ */}
            <Tabs.Content value="about" className="fade-in">
              <div className="form-block">
                <div className="form-block-head">
                  <Gauge size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>依赖体检</h3>
                    <p>分母是必备模块数，分子是当前已具备的模块数</p>
                  </div>
                </div>

                <div className="env-score-row">
                  <div className="env-score-card">
                    <div className="env-score-head">
                      <span>核心必备</span>
                      <span className="env-score-num">
                        {coreReady}<i>/3</i>
                      </span>
                    </div>
                    <div className="env-segments">
                      {coreDeps.map((d) => (
                        <span key={d.label} data-on={d.ok} title={d.label} />
                      ))}
                    </div>
                    <p>媒体处理 · 语音引擎 · Whisper 模型</p>
                    <div className="env-missing">
                      {coreReady === 3
                        ? '核心能力齐备，可以开始转写'
                        : `还缺：${coreDeps.filter((d) => !d.ok).map((d) => d.label).join('、')}`}
                    </div>
                  </div>
                  <div className="env-score-card">
                    <div className="env-score-head">
                      <span>完整能力</span>
                      <span className="env-score-num">
                        {allReady}<i>/5</i>
                      </span>
                    </div>
                    <div className="env-segments">
                      {[...coreDeps, ...optionalDeps].map((d) => (
                        <span key={d.label} data-on={d.ok} title={d.label} />
                      ))}
                    </div>
                    <p>再加 yt-dlp 与 Ollama，解锁在线抓取和语义检索</p>
                    <div className="env-missing">
                      {allReady === 5
                        ? '全部能力已就绪'
                        : `可选未装：${optionalDeps.filter((d) => !d.ok).map((d) => d.label).join('、')}`}
                    </div>
                  </div>
                </div>
              </div>

              <div className="form-block">
                <div className="form-block-head">
                  <Info size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>引擎明细</h3>
                    <p>状态由主进程探测；改动路径后点右上角「重新探测」</p>
                  </div>
                </div>

                <div className="env-group-title">核心必备</div>
                {engineRow(
                  '媒体处理 ffmpeg / ffprobe',
                  coreDeps[0].ok,
                  engines?.ffmpeg.path || engines?.ffmpeg.error,
                  engines?.ffmpeg.version
                )}
                {engineRow(
                  '语音引擎 whisper.cpp / faster-whisper',
                  coreDeps[1].ok,
                  [
                    engines?.whispercpp.ok ? `whisper.cpp ${engines.whispercpp.version || ''}`.trim() : 'whisper.cpp 未就绪',
                    engines?.fasterwhisper.ok
                      ? `faster-whisper ${engines.fasterwhisper.version || ''}`.trim()
                      : 'faster-whisper 未安装'
                  ].join(' · ')
                )}
                {engineRow(
                  'Whisper 模型',
                  coreDeps[2].ok,
                  engines?.models?.map((m) => m.name).join(' / '),
                  engines?.models?.length ? `${engines.models.length} 个 · ${fmtBytes(engines.models[0].sizeBytes)}` : undefined
                )}

                <div className="env-group-title mt14">可选增强</div>
                {engineRow('yt-dlp', !!engines?.ytdlp.ok, engines?.ytdlp.path, engines?.ytdlp.version)}
                {engineRow('Ollama', !!engines?.ollama.ok, engines?.ollama.base, engines?.ollama.models?.join(', '))}

                {!!engines?.models?.length && (
                  <div className="hint mt10">
                    已安装模型：{engines.models.map((m) => `${m.name}（${fmtBytes(m.sizeBytes)}）`).join('、')}
                  </div>
                )}
              </div>

              <div className="form-block">
                <div className="form-block-head">
                  <Info size={16} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <h3>关于</h3>
                    <p>本地优先：文稿、索引、模型全部留在本机</p>
                  </div>
                </div>
                <div className="col" style={{ gap: 6, fontSize: 12.5 }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="dim">版本</span>
                    <span className="mono">{info?.version || '0.1.0'}</span>
                  </div>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="dim">数据目录</span>
                    <span className="mono ellipsis" style={{ maxWidth: 380 }}>
                      {info?.dataDir || draft.dataDir}
                    </span>
                  </div>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="dim">Electron / Node</span>
                    <span className="mono">
                      {info?.electron || '—'} / {info?.node || '—'}
                    </span>
                  </div>
                </div>
                <div className="row mt14" style={{ gap: 8 }}>
                  <Tooltip content="打开数据目录">
                    <Button size="sm" icon={<FolderOpen size={13} />} onClick={() => void api.shell.openPath(info?.dataDir || draft.dataDir)}>
                      打开数据目录
                    </Button>
                  </Tooltip>
                  <Tooltip content="重新探测所有引擎">
                    <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => void probe(true)}>
                      刷新状态
                    </Button>
                  </Tooltip>
                </div>
              </div>
            </Tabs.Content>
          </div>
        </div>
      </Tabs.Root>
    </div>
  )
}

/**
 * 探测到列表就给下拉框，避免手动敲模型名；列表里也留一个「手动输入」，
 * 方便用代理或私有部署时填列表外的模型名。
 */
function ModelSelect({
  value,
  models,
  onChange,
  placeholder
}: {
  value: string
  models: string[]
  onChange: (v: string) => void
  placeholder?: string
}) {
  const [manual, setManual] = useState(false)

  const options = useMemo(() => {
    const set = new Set(models.filter(Boolean))
    if (value) set.add(value)
    return [...set].sort().map((v) => ({ value: v, label: v }))
  }, [models, value])

  if (!options.length || manual) {
    return (
      <div className="row">
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
        {options.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setManual(false)}>
            列表
          </Button>
        )}
      </div>
    )
  }

  return (
    <Select<string>
      value={value}
      onChange={(v) => {
        if (v === '__custom__') setManual(true)
        else onChange(v)
      }}
      options={[...options, { value: '__custom__', label: '✎ 手动输入…' }]}
      placeholder={placeholder}
    />
  )
}
