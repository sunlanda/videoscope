# VideoScope

[![GitHub](https://img.shields.io/badge/github-sunlanda%2Fvideoscope-FB7299?style=flat-square&logo=github)](https://github.com/sunlanda/videoscope)

把 30–90 分钟的长视频，变成可检索、可追问的个人知识库。

本地优先的 Electron 桌面应用：**本地音视频转文稿 + 在线视频抓取 + 按人物建 IP 集的跨期问答**。
支持 macOS / Windows，数据全部留在本机。

另附一个 **Chrome 插件**：在网页视频右下角浮一个按钮，点一下就丢进本机转写队列。

![本地解析](docs/screenshots/local-light.png)

---

## 能做什么

| 能力 | 说明 |
| --- | --- |
| 本地解析 | 多选/拖拽 mp4、mov、mkv、mp3、m4a、wav… 自动抽音轨 + 语音识别 |
| 在线解析 | B 站 / 抖音 / 小红书 / YouTube 链接；**优先抓平台字幕**，没有字幕再下载音频识别 |
| 三语识别 | 中文普通话 / 粤语 / 英语，可多选（多选时按 `auto` 自动判语种） |
| 提速 | 贪心解码 + silero VAD 跳过静音 + 识别串行化；**5 分钟视频 35 秒出稿（8 倍实时）** |
| 下载画质 | 四档可选，默认只取音频流；想留视频时可切 lowest / medium / highest |
| 海报与角标 | 抓平台缩略图，取不到就抽首帧；右下角角标标出平台（B站粉 B / 小红书红 R / 抖音黑 D） |
| 停顿排版 | 用 token 级时间戳的间隙断句分段、自动补标点，产出**能直接读**的文稿 |
| Chrome 插件 | 网页视频右下角按钮 → `videoscope://` 深链唤起应用 → 自动建任务 |
| 合集批处理 | 展开多 P / 合辑，勾选后批量入队 |
| m3u8 直链 | 绕过 yt-dlp，ffmpeg 边拉边转 |
| 文稿库 | 全文检索、整理稿 / 时间轴双视图、导出 Markdown / TXT / SRT |
| IP 知识库 | 把同一人物的多期文稿建成向量索引，跨年份合并问答，答案带 `[n]` 出处与时间戳 |
| 存储体检 | 数据目录逐项拆解 + 核心/可选/可清标注 + 三方依赖体积清单 + 一键清缓存 |
| 三套主题 | 白色 / 黑色 / 粉色，在「设置 → 通用与外观」一键切换 |
| 侧栏可收起 | 点顶部按钮收成 66px 图标栏；导航整行可点，状态存本机 |
| 依赖体检 | 用「核心必备 x/3」「完整能力 x/5」直观看还差哪些模块 |

跨期问答会把不同年份的观点按时间线合并，并逐条给出处：

![IP 知识库问答](docs/screenshots/kb-answer.png)

---

## Chrome 插件：网页视频一键丢进来

`chrome-extension/` 是一个独立的 MV3 扩展，功能类似 Downie 的嗅探按钮，但终点不是下载器而是本应用的转写队列。

**安装**（三步）

1. 装好桌面端并**启动过一次** —— 首次启动会把 `videoscope://` 注册给系统。
2. Chrome 打开 `chrome://extensions` → 右上角开「开发者模式」。
3. 点「加载已解压的扩展程序」，选 `chrome-extension/` 目录。

**用法**

- 鼠标移到任意网页视频上（或视频正在播放），右下角出现紫色 **VideoScope** 按钮。
- 点一下 → 浏览器问"是否打开 VideoScope" → 打开 → 应用切前台，在线页多一条任务。
- 按钮不出现的站点，点工具栏图标 → 「解析当前页面」。
- 弹窗里可以关掉浮层，或调「最小视频宽度」（默认 320px）以避开小广告播放器。

插件只认 DOM 里的 `<video>`，不碰任何站点的私有 API，所以 B 站、抖音、小红书、YouTube、自建播放器都能用，也不会因改版失效。权限只有 `storage` + `activeTab` + host，不上传任何页面内容。

![插件弹窗](docs/screenshots/extension-popup.png)

> 细节与原理见 [`chrome-extension/README.md`](chrome-extension/README.md)。

---

## 三个值得改的设置

**设置 → 语音识别**

| 项 | 默认 | 说明 |
| --- | --- | --- |
| 识别语种 | 中文普通话 + 粤语 + 英语 | 多选时按 `auto` 判语种；只勾一种会锁定，短音频更准 |
| 贪心解码 | 开 | 比 beam=5 快 11%，质量差异可忽略 |
| VAD 跳过静音 | 开 | silero 模型 864KB，首次识别自动下载，省 10% |

> 识别是**单进程串行**的：任务可以并发下载，但同一时刻只有一个在跑 whisper。原因见技术架构 §5 —— macOS 上多进程会抢 Metal GPU，实测并行更慢。日志里会明确写"识别进程排队中"。

![语音识别设置](docs/screenshots/settings-asr.png)

**设置 → 在线解析**

| 项 | 默认 | 说明 |
| --- | --- | --- |
| 下载画质 | 只取音频 | 转写只要音轨。想留视频可选最低/中等/最高；"最低"由各平台自己的格式列表决定 |
| 抓取封面 | 开 | 平台缩略图 → yt-dlp 兜底 → 抽首帧，三级降级 |

**设置 → 通用 → 存储体检**

数据目录 1.88GB 里通常有 1.6GB 是 whisper 模型，属于**核心必需**；剩下的大头多是任务异常退出残留的临时音频，点「清理临时文件」即可释放（只清 `cache/`，不动模型、文稿、索引）。

侧栏底部现在只有 GitHub 入口；换肤在「通用与外观」，ffmpeg / 语音引擎 / yt-dlp 状态灯在「运行环境」，那里用 **核心必备 x/3**、**完整能力 x/5** 两个分数直接告诉你还差什么。侧栏顶部的按钮可以把它收成 66px 图标栏，折叠状态重启后保留。

---

## 快速开始

```bash
cd video-analysis
npm install
npm run dev
```

首次安装如果 Electron 二进制没下下来（代理/镜像问题）：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```

### 依赖的本地引擎

应用不会擅自安装系统软件，但会**自动探测**并给出提示：

```bash
# 必需：媒体处理
brew install ffmpeg          # macOS
# Windows: 下载 ffmpeg release，把 bin 目录加进 PATH

# 推荐：语音识别（二选一）
brew install whisper-cpp     # macOS，Metal 加速，推荐
pip install faster-whisper   # Windows / Linux，或想要 VAD 时

# 推荐：在线视频
brew install yt-dlp
```

`yt-dlp` 缺失时应用会尝试自动下载单文件版；`whisper` 模型可在「设置 → 语音识别 → 模型」里一键下载
（tiny / base / small / medium / large-v3-turbo / large-v3，HuggingFace 失败自动切 hf-mirror）。

#### 国内网络加速

HuggingFace 常常连不上，`hf-mirror` 单连接又只有 0.4 MB/s。模型走分段并行下载：

```bash
bash scripts/fetch-model.sh large-v3-turbo   # 8 段并发，约 12 分钟下完 1.5 GB，可断点续传
```

`brew install` 卡在 `Downloading Homebrew API data` 时，换清华镜像：

```bash
export HOMEBREW_NO_AUTO_UPDATE=1
export HOMEBREW_API_DOMAIN="https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api"
export HOMEBREW_BOTTLE_DOMAIN="https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles"
brew install whisper-cpp
```

### 配置问答模型（可选，但强烈建议）

「设置 → 向量与问答」填任意 OpenAI 兼容接口：

| 场景 | baseUrl | model |
| --- | --- | --- |
| 本地 Ollama | `http://127.0.0.1:11434/v1` | `qwen2.5:7b` / `bge-m3`（向量） |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |

不配置也能用：问答会退化为「原文摘录 + 出处」，检索与文稿功能完全不受影响。

---

## 打包

```bash
npm run pack:mac    # release/VideoScope-0.2.0-arm64.dmg（本机架构）
npm run pack:win    # release/VideoScope-0.2.0-x64.exe
```

- 默认只出 arm64。要打 Intel 或通用包，把 `electron-builder.yml` 里 `mac.target[0].arch`
  改成 `[x64]` 或 `[arm64, x64]`。
- 打包时会把 `videoscope://` 写进 `Info.plist` 的 `CFBundleURLTypes`。**验证协议注册**：

```bash
open "videoscope://parse?url=https://www.bilibili.com/video/BV1xx411c7mD"
```

  应用应切到前台，并在在线解析页多出一条任务。
- 无原生 Node 模块依赖，不需要 `electron-rebuild`。
- 品牌图标是贴近 B 站粉的 `#FFA8C5 → #FB7299 → #E4547F` 渐变 + 白色声波/播放三角，
  Finder / Dock / 窗口 / 侧栏 / 插件共用同一份图。图标由 `scripts/make-icon.cjs` 与
  `scripts/make-ext-icons.cjs` 程序化生成；换配色改渐变值后重跑这两个脚本即可。
- 自用产物未签名。本机构建的包没有 quarantine 属性，可直接双击；
  若复制到别的机器被 Gatekeeper 拦：

```bash
xattr -dr com.apple.quarantine /Applications/VideoScope.app
```

**打包后引擎探测不到？** 从 Finder 启动的 GUI 进程不读 shell profile，PATH 里没有
`/opt/homebrew/bin`。`src/main/proc.ts` 的 `ensurePath()` 已把 Homebrew / MacPorts /
`~/.local/bin` 补进 PATH，`which()` 也改成直接扫 PATH 而不是调外部 `which` 命令。

---

## 目录与数据

```
~/Library/Application Support/video-analysis/     # macOS
%APPDATA%/video-analysis/                          # Windows
├── settings.json          # 配置（含 API Key，请勿分享）
├── bin/                   # 自举下载的 yt-dlp
└── data/                  # 可整体迁移/备份
    ├── tasks.json         # 队列快照
    ├── transcripts/       # 每篇文稿一个 json（含 sentences / paragraphs / poster）
    ├── collections/       # IP 集元数据 + 索引
    ├── models/            # ggml 模型 + silero VAD
    ├── exports/           # 默认导出目录
    └── cache/
        ├── tasks/         # 转写用的 wav，任务结束自动删（异常退出会残留）
        └── thumbs/        # 队列封面，删了会重新生成
```

不确定哪个能删？进「设置 → 通用 → 存储体检」，每一项都标了 **核心 / 可选 / 可清**。

---

## 开发

```bash
npm run dev         # 开发模式（主进程重启 + 渲染 HMR）
npm run build       # 三端构建到 out/
npm run typecheck   # 主进程 + 渲染进程类型检查
```

**核心算法自检**（44 项断言：字幕解析、切块、中文召回、停顿排版、深链解析、画质选择器、平台角标）：

```bash
npm run verify
```

**端到端真实转写**（临时 userData + 模型软链，跑完整流水线后断言文稿 / 段落 / 标点 / 封面 / 清理）：

```bash
npm run e2e
```

**UI 截图自查**（无头渲染 + 内置示例数据，不启动真实 IPC）：

```bash
npm run build
SHOT_THEME=dark SHOT_PAGE=kb SHOT_OUT=/tmp/kb.png npx electron scripts/shot.cjs
```

文档：

- [`docs/需求与功能说明.md`](docs/需求与功能说明.md) —— 场景、功能清单、交互规范、验收标准
- [`docs/技术架构.md`](docs/技术架构.md) —— 架构图、IPC、流水线、数据模型、检索策略、打包

---

## 已知限制

- 平台改版会让 yt-dlp 失效，`yt-dlp -U` 升级即可。
- 抖音/小红书部分内容需要登录态，请在设置里配置 Cookie。
- Whisper 在静音段偶有幻觉句，已做常见模式过滤；人名与数字建议对照原片校对。
- 仅限个人学习研究使用，请遵守各平台条款与版权规定，不要传播抓取内容。

---

## 技术栈

Electron 33 · React 18 · Radix UI · Framer Motion · Zustand · electron-vite · electron-builder
Chrome MV3（插件）· ffmpeg · whisper.cpp + silero VAD · faster-whisper · yt-dlp
自研混合检索（BM25 + 哈希向量 + 可选语义向量）· 自研停顿排版（token 级时间戳 → 句读分段）
