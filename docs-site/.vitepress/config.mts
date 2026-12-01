import { defineConfig } from 'vitepress'

/**
 * 内置使用手册。构建产物会打包进桌面应用，用 vsdocs:// 协议离线打开。
 * link 一律带 .html，避免自定义协议下 cleanUrls 解析不到文件。
 */
export default defineConfig({
  lang: 'zh-CN',
  title: 'VideoScope 使用手册',
  description: '把视频和音频变成能读、能搜、能追问的文稿',
  cleanUrls: false,
  lastUpdated: true,
  themeConfig: {
    logo: '/logo.png',
    nav: [
      { text: '开始使用', link: '/guide/what-it-does.html' },
      { text: '常见问题', link: '/guide/faq.html' }
    ],
    sidebar: [
      {
        text: '开始使用',
        items: [
          { text: '这软件能帮你干什么', link: '/guide/what-it-does.html' },
          { text: '装好它（含 Mac 被拦）', link: '/guide/install.html' },
          { text: '第一次转写', link: '/guide/first-transcript.html' }
        ]
      },
      {
        text: '日常使用',
        items: [
          { text: '文稿怎么读、怎么导出', link: '/guide/read-and-export.html' },
          { text: '在线视频：B站 / 抖音 / 小红书', link: '/guide/online-video.html' },
          { text: '浏览器插件：点一下就转', link: '/guide/chrome-extension.html' },
          { text: '模型选择与速度', link: '/guide/speed-and-model.html' }
        ]
      },
      {
        text: '进阶玩法',
        items: [
          { text: 'IP 知识库：跨期问答', link: '/guide/ip-knowledge-base.html' },
          { text: '文件存哪、怎么备份', link: '/guide/files-and-backup.html' },
          { text: '常见问题与自救', link: '/guide/faq.html' }
        ]
      }
    ],
    search: { provider: 'local' },
    outline: { level: [2, 3], label: '本页目录' },
    docFooter: { prev: '上一篇', next: '下一篇' },
    returnToTopLabel: '回到顶部',
    sidebarMenuLabel: '目录',
    darkModeSwitchLabel: '外观',
    lastUpdated: { text: '更新于' },
    footer: {
      message: '所有转写都在你自己的电脑上完成',
      copyright: '仅限个人学习研究使用'
    }
  }
})
