# 装好它（含 Mac 被系统拦住怎么办）

这一页有点长，但照着做就行。全程大概 10 分钟，其中 8 分钟在等模型下载。

## 第一步：下载对的安装包

打开 [Releases 页面](https://github.com/sunlanda/videoscope/releases/latest)，按你的电脑选：

| 你的电脑 | 下载这个 | 怎么确认 |
| --- | --- | --- |
| Mac，M1 / M2 / M3 / M4 芯片 | `VideoScope-x.x.x-arm64.dmg` | 左上角苹果图标 → 关于本机 → 芯片写着 Apple M 几 |
| Mac，Intel 芯片 | `VideoScope-x.x.x-x64.dmg` | 关于本机 → 处理器写着 Intel |
| Windows，绝大多数电脑 | `VideoScope-x.x.x-x64.exe` | 设置 → 系统 → 关于 → 系统类型写着"基于 x64" |
| Windows，骁龙 / Surface ARM 版 | `VideoScope-x.x.x-arm64.exe` | 同上位置写着"基于 ARM" |

::: warning 别选错架构
选错了不是装不上，就是打开后特别卡。不确定就按上面的方法看一眼，10 秒钟的事。
:::

## 第二步：装上，然后处理"打不开"

### macOS

1. 双击 `.dmg`，把 **VideoScope** 拖进"应用程序"文件夹。
2. **第一次打开一定会被系统拦住**，因为软件没花钱买苹果的开发者签名。这不是病毒，是所有个人开发者都会遇到的事。

被拦住时有三种情况，随便用哪种方法解决：

**情况 A：提示"无法打开，因为无法验证开发者"**

去"应用程序"文件夹，**右键点 VideoScope → 打开**，弹窗里再点一次"打开"。之后就能正常双击了。

**情况 B：弹窗只有"好"，没有"打开"**

打开 **系统设置 → 隐私与安全性**，往下滚，会看到一行"已阻止使用 VideoScope"，点旁边的 **"仍要打开"**，输密码确认。

**情况 C：提示"已损坏，无法打开"**

这是 macOS 给未签名应用的错误提示，不是真的损坏。打开"终端"，粘这一行回车：

```bash
xattr -dr com.apple.quarantine /Applications/VideoScope.app
```

然后再双击就能开了。

### Windows

1. 双击 `.exe`，按向导装（可以改安装目录）。
2. 出现蓝色的 **"Windows 已保护你的电脑"** 时，点 **"更多信息" → "仍要运行"**。
3. 装完从开始菜单启动。

同样是没签名导致的，不是病毒。

## 第三步：装两个"幕后工具"

软件本身不带转写引擎，需要你电脑上有两样东西。别被名字吓到，就是两个命令行小工具。

### macOS：一条命令搞定

打开"终端"，粘贴：

```bash
brew install ffmpeg whisper-cpp yt-dlp
```

没装 Homebrew 的话，先装 Homebrew（官网 brew.sh 有一行命令），再跑上面这句。

### Windows

- **ffmpeg**：去 ffmpeg 官网下 Windows 版压缩包，解压后把 `bin` 文件夹加到系统环境变量 PATH 里。
- **whisper.cpp**：可以从它的 GitHub Releases 下预编译的 Windows 版本，同样加到 PATH。
- **yt-dlp**：可以不装，软件需要时会自己下载。

::: tip 国内网络装不动？
`brew install` 卡在 `Downloading Homebrew API data` 的话，先执行：

```bash
export HOMEBREW_NO_AUTO_UPDATE=1
export HOMEBREW_API_DOMAIN="https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api"
export HOMEBREW_BOTTLE_DOMAIN="https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles"
```
:::

## 第四步：下载语音模型（约 1.6GB）

这是真正负责"听懂人话"的文件，只需下载一次。

打开软件 → **设置 → 语音识别 → 模型** → 选 `large-v3-turbo` → 点下载。

如果下载一直失败或特别慢，关掉软件，在终端里跑：

```bash
bash scripts/fetch-model.sh large-v3-turbo
```

这个脚本会分段并发下载，支持断点续传，国内网络一般十几分钟能下完。

## 第五步：确认都齐了

打开 **设置 → 运行环境**，看上面的分数：

- **核心必备 3/3**：ffmpeg、语音引擎、模型都齐了，可以开始用。
- 只有 2/3 或者 1/3：看下面红字提示缺哪个，回去补。

下面的"可选增强"（yt-dlp、Ollama）不齐也不影响本地视频转写。

---

装好了？去试第一条视频：[第一次转写](/guide/first-transcript.html)
