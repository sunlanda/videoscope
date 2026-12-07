# VideoScope

[![GitHub](https://img.shields.io/badge/github-videoscope-FB7299?style=flat-square&logo=github)](https://github.com/sunlanda/videoscope)
[![Release](https://img.shields.io/badge/release-v1.0.5-FB7299?style=flat-square)](https://github.com/sunlanda/videoscope/releases)

把视频和音频变成**能读、能搜、能追问**的文稿。全部在本机完成，不上传视频，不需要注册账号。

![本地解析](docs/screenshots/local-light.png)

---

## 第一步：下载与安装

去 [Releases 页面](https://github.com/sunlanda/videoscope/releases) 下载对应平台的安装包。**选错架构会装不上或很慢**，按下表选：

| 你的设备 | 下载文件 | 怎么判断 |
| --- | --- | --- |
| Mac（M1 / M2 / M3 / M4，2020 年后） | `VideoScope-1.0.5-arm64.dmg` | 苹果菜单 → 关于本机 → 芯片名含 Apple / M 系列 |
| Mac（Intel 处理器） | `VideoScope-1.0.5-x64.dmg` | 关于本机 → 处理器写 Intel |
| Windows（Intel / AMD，绝大多数） | `VideoScope-1.0.5-x64.exe` | 设置 → 系统 → 关于 → 系统类型写「64 位操作系统，基于 x64 的处理器」 |
| Windows（骁龙 / Surface ARM） | `VideoScope-1.0.5-arm64.exe` | 同上位置写「基于 ARM 的处理器」 |

> 不确定 Mac 架构？点左上角苹果图标 →「关于本机」，看「芯片」一行。

### macOS 安装（含权限步骤）

1. 双击 `.dmg`，把 **VideoScope** 拖进「应用程序」文件夹。
2. **首次打开会被系统拦截**，这是未签名应用的正常现象，按任一方式处理：
   - 在「应用程序」里 **右键 VideoScope → 打开** → 弹窗点「打开」；或
   - 先双击一次（会提示无法打开），再去 **系统设置 → 隐私与安全性**，找到底部提示点「仍要打开」。
3. 若提示「已损坏，无法打开」：打开「终端」执行一行命令，然后重新双击：

   ```bash
   xattr -dr com.apple.quarantine /Applications/VideoScope.app
   ```

4. 应用会请求**文件夹访问权限**（选择本地视频时）和**网络访问**（抓取在线视频时），按需允许即可；数据始终留在本机。

### Windows 安装

1. 双击 `.exe`，按向导安装（可以选择安装目录）。
2. 出现 **「Windows 已保护你的电脑」** 时：点 **「更多信息」→「仍要运行」**。这是未签名应用的正常提示。
3. 安装完从开始菜单启动即可。

### 首次启动：下载识别模型（约 1.6GB）

首次转写前需要下载一个语音模型，**只需一次**：

1. 打开 **设置 → 语音识别 → 模型**
2. 选 `large-v3-turbo`（推荐，速度与准确率平衡）→ 点下载
3. 国内网络若下载慢或失败，关掉应用，在终端执行（8 段并发，约 12 分钟，可断点续传）：

   ```bash
   bash scripts/fetch-model.sh large-v3-turbo
   ```

模型放在应用数据目录，后续所有转写都复用它。详见下方「数据存在哪」。

### 安装媒体引擎（必需）

应用会**自动探测**本机引擎，没装时「设置 → 运行环境」会显示缺失，按下面装：

```bash
# macOS
brew install ffmpeg whisper-cpp yt-dlp

# Windows：下载 ffmpeg 和 yt-dlp 的可执行文件，把所在目录加入 PATH
# 语音引擎 whisper.cpp 或 faster-whisper 二选一即可
```

- `yt-dlp` 缺失时应用会尝试自动下载单文件版。
- macOS 用 `whisper-cpp` 可走 Metal 加速，推荐；Windows 用 `pip install faster-whisper`。
- 装完回到「设置 → 运行环境」，看到 **核心必备 3/3** 就齐了。

> 如果 `brew install` 卡在 `Downloading Homebrew API data`，用国内镜像：
>
> ```bash
> export HOMEBREW_NO_AUTO_UPDATE=1
> export HOMEBREW_API_DOMAIN="https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api"
> export HOMEBREW_BOTTLE_DOMAIN="https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles"
> brew install ffmpeg whisper-cpp yt-dlp
> ```

---

## 第二步：3 分钟上手

**转写本地视频/音频**

1. 左侧「本地解析」→ 点「添加文件」或直接把 mp4 / mov / mp3 / m4a / wav 拖进来（可多选）
2. 等进度条走完（5 分钟视频约 35 秒）
3. 在「文稿库」打开，按段落阅读，可导出 Markdown / TXT / SRT

**转写在线视频**

1. 左侧「在线解析」→ 粘贴 B站 / 抖音 / 小红书 / YouTube 链接
2. 优先抓平台字幕，没有字幕才下载音频识别（默认只取音轨，省流量）
3. 队列卡片左侧显示封面，右下角角标标出平台；卡片右下角「查看源文件」可定位到这次下载的文件

**把手头已有的文档也放进文稿库**

1. 左侧「文稿库」→ 右上角「导入文档」（也可以直接把文件拖进页面）
2. 支持 `.txt .md .docx .pdf .srt .vtt .html .rtf .doc`，直接抽文字，不跑语音识别
3. 导入后与转写稿一样能全文检索、加入 IP 集问答、导出 Markdown（没有时间轴，所以不导出字幕）

**跨期问答（可选）**

1. 左侧「IP 知识库」→ 新建集合，把同一人物的多期文稿加进去
2. 设置 → 向量与问答，填任意 OpenAI 兼容接口（本地 Ollama / DeepSeek / OpenAI 都行）
3. 提问时答案带 `[n]` 出处和时间戳，点击可跳回原文

> 不配置问答接口也能用：问答会退化为「原文摘录 + 出处」，检索与文稿功能不受影响。

---

## 能做什么

| 能力 | 说明 |
| --- | --- |
| 本地解析 | 多选/拖拽 mp4、mov、mkv、mp3、m4a、wav… 自动抽音轨 + 语音识别 |
| 在线解析 | B站 / 抖音 / 小红书 / YouTube 链接；**优先抓平台字幕**，没有字幕再下载音频识别 |
| 三语识别 | 中文普通话 / 粤语 / 英语，可多选（多选时按 `auto` 自动判语种） |
| 提速 | 贪心解码 + silero VAD 跳过静音 + 识别串行化；**5 分钟视频 35 秒出稿（8 倍实时）** |
| 下载画质 | 四档可选，默认只取音频流；想留视频时可切 lowest / medium / highest |
| 下载去向 | 可指定任意文件夹（文件名用视频标题）+ 一键打开；任务卡片「查看源文件」定位到具体文件 |
| 海报与角标 | 抓平台缩略图，取不到就抽首帧；右下角角标标出平台（B站粉 B / 小红书红 R / 抖音黑 D） |
| 停顿排版 | 用 token 级时间戳的间隙断句分段、自动补标点，产出**能直接读**的文稿 |
| Chrome 插件 | 网页视频右下角按钮 → `videoscope://` 深链唤起应用 → 自动建任务 |
| 合集批处理 | 展开多 P / 合辑，勾选后批量入队 |
| m3u8 直链 | 绕过 yt-dlp，ffmpeg 边拉边转 |
| 文稿库 | 全文检索、整理稿 / 时间轴双视图、导出 Markdown / TXT / SRT |
| 文档导入 | txt / md / docx / pdf / srt / vtt / html / rtf / doc 直接抽文字入库（PDF 支持中文，GBK txt 自动识别） |
| IP 知识库 | 把同一人物的多期文稿建成向量索引，跨年份合并问答，答案带 `[n]` 出处与时间戳 |
| 存储体检 | 数据目录逐项拆解 + 核心/可选/可清标注 + 三方依赖体积清单 + 一键清缓存 |
| 三套主题 | 白色 / 黑色 / 粉色，在「设置 → 通用与外观」一键切换 |
| 侧栏可收起 | 点顶部按钮收成 66px 图标栏；导航整行可点，状态存本机 |

跨期问答会把不同年份的观点按时间线合并，并逐条给出处：

![IP 知识库问答](docs/screenshots/kb-answer.png)

---

## Chrome 插件：网页视频一键丢进来

`chrome-extension/` 是一个独立的 MV3 扩展，功能类似 Downie 的嗅探按钮，但终点不是下载器而是本应用的转写队列。

**安装**（三步）

1. 装好桌面端并**启动过一次** —— 首次启动会把 `videoscope://` 注册给系统。
2. 在应用里点左下角的 **「浏览器插件」**，选保存位置，会直接导出一份 `VideoScope-Extension-1.0.5.zip` 并定位到文件；解压到固定目录（比如「文稿/VideoScope 插件」）。也可以去 [Releases 页面](https://github.com/sunlanda/videoscope/releases) 下载同一个包。
3. Chrome 打开 `chrome://extensions` → 右上角开「开发者模式」→ 点「加载已解压的扩展程序」，选解压出来的目录。

**用法**

- 鼠标移到任意网页视频上（或视频正在播放），右下角出现粉色 **VideoScope** 按钮。按钮比播放器控件**高约 60px**，不会压住进度条与全屏/设置按钮。
- 点一下 → 浏览器问「是否打开 VideoScope」→ 打开 → 应用切前台，在线页多一条任务。
- 按钮不出现的站点，点工具栏图标 → 「解析当前页面」。
- 弹窗里可以关掉浮层，或调「最小视频宽度」（默认 320px）以避开小广告播放器。

![按钮位置：比控件高出一截](docs-site/public/ext/button-placement.jpg)

插件只认 DOM 里的 `<video>`，不碰任何站点的私有 API，所以 B站、抖音、小红书、YouTube、自建播放器都能用，也不会因改版失效。权限只有 `storage` + `activeTab` + host，不上传任何页面内容。

![插件弹窗](docs/screenshots/extension-popup.png)

> 细节与原理见 [`chrome-extension/README.md`](chrome-extension/README.md)。

---

## 常用设置

**设置 → 语音识别**

| 项 | 默认 | 说明 |
| --- | --- | --- |
| 识别语种 | 中文普通话 + 粤语 + 英语 | 多选时按 `auto` 判语种；只勾一种会锁定，短音频更准 |
| 贪心解码 | 开 | 比 beam=5 快 11%，质量差异可忽略 |
| VAD 跳过静音 | 开 | silero 模型 864KB，首次识别自动下载，省 10% |

> 识别是**单进程串行**的：任务可以并发下载，但同一时刻只有一个在跑 whisper。macOS 上多进程会抢 Metal GPU，实测并行更慢。日志里会明确写「识别进程排队中」。

![语音识别设置](docs/screenshots/settings-asr.png)

**设置 → 在线解析**

| 项 | 默认 | 说明 |
| --- | --- | --- |
| 下载画质 | 只取音频 | 转写只要音轨。想留视频可选最低/中等/最高；「最低」由各平台自己的格式列表决定 |
| 下载位置 | 留空 = 临时缓存 `cache/tasks` | 点「选择」可指定任意文件夹；指定后下载直接落到那里，文件名用视频标题，不会被清理 |
| 抓取封面 | 开 | 平台缩略图 → yt-dlp 兜底 → 抽首帧，三级降级 |

> 留空时，转写完成后默认清理下载的音视频（转写只要声音）。想留在默认位置：**设置 → 通用 → 保留下载的音频**；想自己管理，就直接把「下载位置」指到一个文件夹——那里的文件永远不会被清理。

**设置 → 通用 → 存储体检**

数据目录里通常 1.6GB 是 whisper 模型（核心必需）；剩下的大头多是任务异常退出残留的临时音频，点「清理临时文件」即可释放（只清 `cache/`，不动模型、文稿、索引）。每一项都标了 **核心 / 可选 / 可清**。

![存储体检](docs/screenshots/settings-storage.png)

---

## 数据存在哪

```
macOS: ~/Library/Application Support/video-analysis/
Windows: %APPDATA%\video-analysis\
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

应用显示名是 **VideoScope**，数据目录则固定沿用 `video-analysis`：老版本升级不需要迁移，模型、文稿、合集索引原地可用。备份或换机时把整个目录拷走即可。

---

## 常见问题

| 现象 | 处理 |
| --- | --- |
| Mac 提示「无法打开 / 已损坏」 | 按上方权限步骤右键打开，或执行 `xattr -dr com.apple.quarantine /Applications/VideoScope.app` |
| Windows 提示病毒 / SmartScreen | 点「更多信息 → 仍要运行」，这是未签名应用的正常提示 |
| 「运行环境」显示 ffmpeg 缺失 | 装 ffmpeg 并加入 PATH，重启应用；macOS 用 `brew install ffmpeg` |
| 识别很慢 / 日志说排队 | 同一时刻只跑一个识别进程是刻意设计（避免抢 GPU）；别同时转多个任务 |
| 模型下载失败 | 用 `bash scripts/fetch-model.sh large-v3-turbo` 分段并发下载 |
| 在线视频没封面 | 平台返回占位图时会自动抽首帧；确认「设置 → 在线解析 → 抓取封面」是开 |
| 抖音/小红书解析失败 | 部分内容需要登录态，在设置里配置 Cookie |
| 数据目录太大 | 「设置 → 通用 → 存储体检」看逐项体积，点「清理临时文件」 |
| 平台改版导致抓取失效 | `yt-dlp -U` 升级 |
| 不知道从哪下手 | 菜单「帮助 → 技术文档」，或用侧栏左下角的「技术文档」，里面有 10 篇面向非开发者的图文说明 |
| 想直接导入几个文件 | 菜单「文件 → 导入视频或音频…」（⌘O / Ctrl+O），可多选，选完直接进队列 |

仅限个人学习研究使用，请遵守各平台条款与版权规定，不要传播抓取内容。

---

## 开发者指南

```bash
git clone https://github.com/sunlanda/videoscope.git
cd video-analysis
npm install
npm run dev
```

首次安装如果 Electron 二进制没下下来（代理/镜像问题）：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```

```bash
npm run build       # 三端构建到 out/
npm run typecheck   # 主进程 + 渲染进程类型检查
npm run verify      # 47 项算法自检（字幕解析、切块、中文召回、停顿排版、深链解析等）
npm run test:doc    # 19 项文档导入自检（GBK / docx / PDF / SRT / HTML 实抽）
npm run e2e         # 端到端真实转写（临时 userData + 模型软链）
```

**打包**（产物带架构后缀，位于 `release/`）：

```bash
npm run pack:mac    # arm64 + x64 两个 dmg
npm run pack:win    # x64 + arm64 两个 exe
npm run dmg:clean   # 单独跑一次磁盘映像体检（打包脚本里已自动执行）
```

打包前会先跑 `dmg:clean`：把上一次构建中断后残留的临时磁盘映像卸载掉。不清理的话，`hdiutil resize` 会一直返回 `资源暂时不可用 (35)`，dmg 步骤必失败，详见下方「常见问题」。

打包时会把 `videoscope://` 写进 `Info.plist` 的 `CFBundleURLTypes`。验证协议注册：

```bash
open "videoscope://parse?url=https://www.bilibili.com/video/BV1xx411c7mD"
```

应用应切到前台，并在在线解析页多出一条任务。无原生 Node 模块依赖，不需要 `electron-rebuild`（唯一的运行期依赖是纯 JS 的 `pdfjs-dist`，用于 PDF 抽文字）。

品牌图标是贴近 B 站粉的 `#FFA8C5 → #FB7299 → #E4547F` 渐变 + 白色声波/播放三角，Finder / Dock / 窗口 / 侧栏 / 插件共用同一份图。由 `scripts/make-icon.cjs` 与 `scripts/make-ext-icons.cjs` 程序化生成，换配色改渐变值后重跑即可。

文档：

- [`docs/需求与功能说明.md`](docs/需求与功能说明.md) —— 场景、功能清单、交互规范、验收标准
- [`docs/技术架构.md`](docs/技术架构.md) —— 架构图、IPC、流水线、数据模型、检索策略、打包

---

## 常见问题

### `npm run pack:mac` 报 `hdiutil: resize: failed. 资源暂时不可用 (35)`

不是磁盘满了，也不是 electron-builder 配错，而是**上一次构建失败 / 被 Ctrl-C 中断后，留在系统里的僵尸磁盘映像**。

dmg 的构建流程是：`hdiutil create` 造一个读写镜像 → `hdiutil resize` 放大到 1.1 倍 → 挂载、摆图标 → 转成压缩 dmg。中断会让临时镜像停在「已 attach、但挂载点已消失」的状态，此时再对下一个镜像 resize 就会返回 `35 / EAGAIN`，而且会一直复现。

自查：

```bash
hdiutil info | grep image-path   # 出现指向 /var/folders/.../T/... 的 dmg 就是残留
```

处理：

```bash
npm run dmg:clean                # 只清理"文件已删除"或"系统临时目录里的"构建镜像
```

如果还有卷挂在 `/Volumes/VideoScope*` 上，手动 `hdiutil detach /Volumes/<卷名>` 一次即可。实在不行重启一次系统，DiskImages 服务状态会被重置。

`pack:*` 脚本已经内置了 `dmg:clean`，正常情况下不会再遇到。electron-builder 25.x 对这个错误只会原样重试 6 次，26.x 才会在错误码 16 / 35 时自动 `detach -force`，所以环境特别脏时升级 builder 也有帮助。

---

## 技术栈

Electron 33 · React 18 · Radix UI · Framer Motion · Zustand · electron-vite · electron-builder
Chrome MV3（插件）· ffmpeg · whisper.cpp + silero VAD · faster-whisper · yt-dlp
自研混合检索（BM25 + 哈希向量 + 可选语义向量）· 自研停顿排版（token 级时间戳 → 句读分段）
