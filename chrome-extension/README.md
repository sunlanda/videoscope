# VideoScope 视频嗅探（Chrome 扩展）

在网页视频的**右下角**浮一个按钮（比播放器控件高约 60px，不会压住进度条和全屏按钮），点一下就把当前页链接通过 `videoscope://` 丢给本机 VideoScope，自动建任务、下载、转写。

不依赖任何站点的私有 API：只认 DOM 里的 `<video>`，所以 B 站、抖音、小红书、YouTube、自建播放器都能用。

## 安装

1. 先装好桌面端（`/Applications/VideoScope.app`），并启动过一次 —— 首次启动会把自己注册成 `videoscope://` 的处理程序。应用侧栏左下角的「浏览器插件」可以直接导出本扩展的 zip。
2. 打开 Chrome → `chrome://extensions` → 右上角打开「开发者模式」。
3. 点「加载已解压的扩展程序」，选择本目录 `chrome-extension/`。
4. 打开任意视频页，鼠标移到视频上，右下角会出现粉色 **VideoScope** 按钮。

## 使用

- **悬浮按钮**：鼠标悬停在视频上（或视频正在播放）时出现，点击后浏览器会问「是否打开 VideoScope」，选「打开」。应用会切到前台并把链接加入在线解析队列。
- **工具栏弹窗**：也可以点扩展图标 → 「解析当前页面」，适合按钮没出现的站点。
- **开关**：弹窗里可以关掉悬浮按钮，或把「最小视频宽度」调大，避免小广告播放器也出现按钮。

## 工作原理

```mermaid
sequenceDiagram
  participant P as 网页
  participant C as content.js
  participant B as background.js
  participant L as launch.html
  participant A as VideoScope.app

  P->>C: 鼠标悬停 <video>
  C->>C: 右下角浮出按钮
  C->>B: vs:parse {url, title}
  B->>L: 打开中转页
  L->>A: videoscope://parse?url=...
  A->>A: 建在线任务 + 聚焦窗口
  A-->>L: 应用前置
  L->>L: 2.6s 后自动关闭
```

为什么要有 `launch.html`：内容脚本里直接跳 `videoscope://` 会让页面导航走掉，而且部分站点的 CSP 会拦。放在扩展页里触发最稳，还能自己关掉标签页。

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `storage` | 记住开关与最小宽度 |
| `activeTab` | 弹窗里读取当前标签页的标题 / 链接 |
| `host_permissions: <all_urls>` | 在每个页面注入悬浮按钮（只读 DOM，不上传任何数据） |

扩展本身**不联网**，也不收集任何信息。

## 排障

### 加载时报错 / 提示清单文件不可用

按这几条逐一排：

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `Localization used, but default_locale wasn't specified` | 目录里有 `_locales/` 但 manifest 没写 `default_locale` | 删掉空的 `_locales/` 目录，或补 `default_locale` + `messages.json` |
| `Manifest file is missing or unreadable` | 选错目录（选到了上层目录） | 必须选到 `manifest.json` 所在的**那一层** |
| `Could not load icon ...` | 图标缺失或尺寸与声明不符 | 检查 `icons/` 四个尺寸是否齐全且真实为 16/32/48/128 |
| 加载后没有任何反应 | 装了但没启用，或页面是安装前打开的 | 确认开关为开，然后**刷新**目标网页 |

改完扩展代码后一定要在 `chrome://extensions` 点一次**刷新**按钮；已经打开的网页也要刷新，否则跑的还是旧的内容脚本。

### 点了按钮，应用没被唤起

先确认协议注册指向的是哪个 app：

```bash
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister \
  -dump | grep -B2 -A2 videoscope
```

如果 `path:` 指向的不是 `/Applications/VideoScope.app`（比如某个 `/tmp/xxx.app` 备份），系统就会去启动那个副本：

```bash
# 重新登记正式应用，并注销残留副本
lsregister -f /Applications/VideoScope.app
lsregister -u /path/to/旧的副本.app
```

如果提示「找不到应用」，说明桌面端还没装进 `/Applications`，或装好后没启动过（首次启动才注册协议）。

### 按钮不出现

1. 视频宽度小于 320——弹窗里把「最小视频宽度」调小；
2. 视频所在的 `<video>` 被站点塞进跨域 iframe——本扩展不注入子框架，改用工具栏弹窗解析；
3. 弹窗里的总开关被关掉了。

## 开发与测试

扩展是纯静态资源，没有构建步骤。改完 `chrome://extensions` 刷新即可。

自动化测试在仓库根目录：

```bash
npm run test:ext        # manifest / 消息协议 / 链接契约（21 项）
npm run test:ext:e2e    # Electron 真实加载扩展，验证注入与唤起链接（19 项）
npm run test:ext:live   # 追加真机唤起，会往应用队列加一条任务
```

`test:ext:e2e` 会把截图写到 `docs/screenshots/`，可以直接看按钮位置和配色对不对。

发布包用 `zip` 打到 `release/VideoScope-Extension-<版本>.zip`，解压后选里面的目录加载即可。**打包前记得把 `manifest.json` 的 `version` 和应用版本对齐**，测试里有一项专门检查这个。
