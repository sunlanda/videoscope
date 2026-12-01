/**
 * 平台标识：队列卡片右下角的角标用它渲染。
 * 颜色取自各平台品牌色，字母取首字母（B / R / D / Y / K）。
 */

export interface PlatformMeta {
  key: string
  label: string
  letter: string
  /** 角标背景色 */
  color: string
  /** 角标文字色 */
  text: string
}

const TABLE: PlatformMeta[] = [
  { key: 'bilibili', label: 'B站', letter: 'B', color: '#FB7299', text: '#ffffff' },
  { key: 'xiaohongshu', label: '小红书', letter: 'R', color: '#FF2442', text: '#ffffff' },
  { key: 'douyin', label: '抖音', letter: 'D', color: '#161823', text: '#ffffff' },
  { key: 'youtube', label: 'YouTube', letter: 'Y', color: '#FF0033', text: '#ffffff' },
  { key: 'kuaishou', label: '快手', letter: 'K', color: '#FF6600', text: '#ffffff' },
  { key: 'weixin', label: '微信', letter: 'W', color: '#07C160', text: '#ffffff' },
  { key: 'weibo', label: '微博', letter: 'M', color: '#E6162D', text: '#ffffff' },
  { key: 'local', label: '本地', letter: 'L', color: '#6B7280', text: '#ffffff' }
]

function keyOf(input?: string): string {
  if (!input) return ''
  const s = input.toLowerCase()
  if (s.includes('bilibili') || s === 'b站' || s === 'bilibili') return 'bilibili'
  if (s.includes('xiaohongshu') || s.includes('xhslink') || s === '小红书') return 'xiaohongshu'
  if (s.includes('douyin') || s === '抖音') return 'douyin'
  if (s.includes('youtube') || s.includes('youtu.be')) return 'youtube'
  if (s.includes('kuaishou') || s === '快手') return 'kuaishou'
  if (s.includes('weixin') || s.includes('wechat') || s === '微信') return 'weixin'
  if (s.includes('weibo') || s === '微博') return 'weibo'
  if (!input) return 'local'
  return ''
}

/** site 名称或链接 → 平台标识；未知平台用首字母 + 中性灰 */
export function platformOf(site?: string, url?: string): PlatformMeta {
  const key = keyOf(site) || keyOf(url)
  if (key) return TABLE.find((t) => t.key === key) || TABLE[TABLE.length - 1]
  if (url && /^https?:/i.test(url)) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '')
      const letter = host.charAt(0).toUpperCase() || 'V'
      return { key: 'web', label: host, letter, color: '#6B7280', text: '#ffffff' }
    } catch {
      /* ignore */
    }
  }
  return TABLE[TABLE.length - 1]
}
