# VideoScope 视频嗅探（Chrome 扩展）

在网页视频的**右下角**浮一个按钮，点一下就把当前页链接通过 `videoscope://` 丢给本机 VideoScope，自动建任务、下载、转写。

不依赖任何站点的私有 API：只认 DOM 里的 `<video>`，所以 B 站、抖音、小红书、YouTube、自建播放器都能用。

## 安装

1. 先装好桌面端（`/Applications/VideoScope.app`），并启动过一次 —— 首次启动会把自己注册成 `videoscope://` 的处理程序。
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
