/**
 * 轻量自检：不依赖 Electron 运行时，验证字幕解析、切块、检索排序。
 * 运行：npx esbuild scripts/verify.ts --bundle --platform=node --format=cjs \
 *        --alias:@shared=./src/shared --external:electron --outfile=/tmp/verify.cjs
 *        ELECTRON_RUN_AS_NODE=1 electron /tmp/verify.cjs
 */
import { parseSubtitle } from '../src/main/subtitles'
import { chunkTranscript, composeParagraphs } from '../src/main/transcripts'
import { bm25Scores, hashEmbed, tokenize } from '../src/main/rag'
import { formatTranscript } from '../src/main/format'
import { parseDeepLink } from '../src/main/deeplink'
import { formatSelector, safeMediaName } from '../src/main/online'
import { platformOf } from '@shared/platform'
import { imageMime } from '../src/main/image'
import type { Transcript } from '@shared/types'

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    console.error('✗', msg)
    process.exitCode = 1
  } else {
    console.log('✓', msg)
  }
}

/* 1. WebVTT 解析 */
const vtt = `WEBVTT

00:00:01.000 --> 00:00:04.000
大家好，今天我们聊聊居民资产负债表。

00:00:04.000 --> 00:00:08.500
<c>关于个人房产投资的建议</c>，先看现金流。

00:00:08.500 --> 00:00:12.000
&amp;租售比，最后才看涨跌。
`
const segs = parseSubtitle(vtt)
assert(segs.length === 3, `VTT 解析出 3 段（实际 ${segs.length}）`)
assert(segs[1].text.includes('个人房产投资的建议'), '去除 <c> 标签')
assert(segs[0].end === 4, '时间轴解析正确')

/* 2. 段落重组 */
const para = composeParagraphs(segs)
assert(para.includes('居民资产负债表') && para.includes('租售比'), '段落重组保留内容')

/* 3. 切块与重叠 */
const long: Transcript = {
  id: 't1',
  title: '测试文稿',
  source: 'x',
  kind: 'local',
  durationSec: 600,
  text: '',
  words: 0,
  createdAt: Date.now(),
  segments: Array.from({ length: 60 }).map((_, i) => ({
    start: i * 10,
    end: i * 10 + 10,
    text: `这是第${i}句测试内容，用来验证切块逻辑是否会把一句话切断，以及重叠是否生效。`
  }))
}
const chunks = chunkTranscript(long, 200, 60)
assert(chunks.length > 3, `长文稿切出多块（${chunks.length} 块）`)
assert(
  chunks.every((c) => c.text.length >= 40),
  '每块都有实质内容'
)
assert(
  chunks.every((c) => c.end > c.start),
  '每块时间区间有效'
)
const totalLen = long.segments.reduce((a, s) => a + s.text.length, 0)
assert(
  chunks.reduce((a, c) => a + c.text.length, 0) >= totalLen,
  '切块内容覆盖全文（含重叠）'
)

/* 4. 中文检索排序（BM25 + 哈希向量） */
const docs = [
  '年轻人买房的策略今年要改一改，不要一步到位，先租后买先小后大。',
  '低利率环境下现金不是垃圾而是期权，但不能超过家庭净资产三成。',
  '今天讲讲半导体设备的国产替代进度和订单周期。',
  '个人房产投资的建议：先看现金流，再看租售比，最后才看涨跌。'
]
const rank = (q: string) =>
  bm25Scores(tokenize(q), docs)
    .map((s, i) => ({ i, s }))
    .sort((a, b) => b.s - a.s)

assert(rank('年轻人买房应该注意什么')[0].i === 0, '买房问题召回正确片段')
assert(rank('半导体设备国产替代')[0].i === 2, '半导体问题召回正确片段')
assert(rank('租售比怎么算')[0].i === 3, '租售比问题召回正确片段')
assert(rank('不要一步到位是什么意思')[0].i === 0, '口语化转述也能召回')
assert(
  rank('现金应该留多少')
    .slice(0, 2)
    .some((x) => x.i === 1),
  '现金问题命中前二（现金 / 现金流语义相近）'
)

const qv = hashEmbed('年轻人买房')
assert(qv.length === 512, '哈希向量维度固定')
assert(Math.abs(Math.sqrt(qv.reduce((a, x) => a + x * x, 0)) - 1) < 0.02, '向量已 L2 归一化')
assert(tokenize('居民资产负债表').includes('资产'), '中文分词产生 bigram')

/* 5. 按停顿排版（token 级时间戳） */
const tok = (start: number, end: number, text: string) => ({ start, end, text })
const tokens = [
  tok(0, 0.4, '今天'),
  tok(0.45, 0.8, '我们'),
  tok(0.9, 1.5, '来聊聊'),
  tok(1.6, 2.2, '房产投资'),
  // 2.1 秒的大停顿 → 断句并分段
  tok(4.3, 4.7, '的建议'),
  tok(4.8, 5.2, '：先看现金流'),
  tok(5.3, 5.6, '，'),
  tok(5.7, 6.2, '再看租售比'),
  // 0.35 秒停顿但上文只有 1 个字，不应插逗号
  tok(6.55, 6.9, '最后'),
  tok(7.0, 7.6, '才看涨跌')
]
const fmt = formatTranscript(tokens)
assert(fmt.paragraphs.length >= 2, `大停顿切成多段（${fmt.paragraphs.length} 段）`)
assert(fmt.sentences.length >= 2, `至少两句（${fmt.sentences.length} 句）`)
assert(/[。！？]$/.test(fmt.sentences[0].text), '句末补了标点')
assert(!/先，租|才，看/.test(fmt.text), '短停顿没有被误插逗号')
assert(fmt.paragraphs.every((p) => p.end >= p.start), '段落时间区间有效')
assert(
  fmt.sentences.every((s2, i) => i === 0 || s2.start >= fmt.sentences[i - 1].start),
  '句子时间递增'
)
const qa = formatTranscript([tok(0, 0.3, '你觉得房价还会涨吗')])
assert(qa.text.endsWith('？'), '疑问句补问号')

/* 6. 深链解析 */
const dl = parseDeepLink(
  'videoscope://parse?url=' + encodeURIComponent('https://www.bilibili.com/video/BV1xx411c7mD') + '&title=' + encodeURIComponent('测试标题')
)
assert(!!dl && dl.url.includes('bilibili.com'), '解析 videoscope://parse 深链')
assert(dl?.title === '测试标题', '深链带出标题')
assert(parseDeepLink('videoscope:///parse?url=https%3A%2F%2Fyoutu.be%2Fabc')?.from === 'extension', '支持三斜杠写法')
assert(parseDeepLink('videoscope://parse?url=javascript:alert(1)') === null, '拒绝非 http 链接')
assert(parseDeepLink('https://bilibili.com/video/BV1') === null, '拒绝普通网页链接')

/* 7. 下载画质与平台角标 */
assert(formatSelector('audio').includes('worstaudio'), '默认只下最低码率音轨')
assert(formatSelector('lowest').includes('height<=360'), '最低画质限 360p')
assert(formatSelector('highest').includes('bestvideo'), '最高画质选 bestvideo')
assert(platformOf('B站').letter === 'B' && platformOf('B站').color === '#FB7299', 'B 站角标粉色 B')
assert(platformOf('小红书').letter === 'R', '小红书角标 R')
assert(platformOf('抖音').letter === 'D' && platformOf('抖音').color === '#161823', '抖音角标黑色 D')
assert(platformOf(undefined, 'https://www.youtube.com/watch?v=x').letter === 'Y', '未知 site 时按链接识别 YouTube')
assert(platformOf(undefined, '/Users/a/b.mp4').key === 'local', '本地文件回落 L')

/* 8. 封面格式识别：不能靠扩展名 */
const pngHead = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
assert(imageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0])) === 'image/jpeg', 'JPEG 文件头识别')
assert(imageMime(pngHead) === 'image/png', 'PNG 文件头识别')
assert(imageMime(Buffer.from('RIFF0000WEBPVP8 ')) === 'image/webp', 'WebP 文件头识别')
assert(imageMime(Buffer.from('0000ftypavif')) === 'image/avif', 'AVIF 文件头识别')
assert(imageMime(Buffer.from('<html>error</html>')) === null, 'HTML 错误页不会冒充图片')
assert(imageMime(Buffer.from([])) === null, '空文件直接判失败')

/* 9. 下载文件名：自定义下载目录用视频标题命名 */
const name = safeMediaName('【访谈】居民资产负债表 / 收缩: 2026?*', '.mp4')
assert(name.endsWith('.mp4'), '下载文件名保留扩展名')
assert(!/[\\/:*?"<>|]/.test(name), '下载文件名去掉各平台非法字符')
assert(name.includes('居民资产负债表'), '下载文件名保留中文标题')
assert(safeMediaName('   ', '.m4a').length > 5, '空标题有兜底文件名')
assert(safeMediaName('长'.repeat(220), '.mp4').length <= 120 + 4, '超长标题被截断')

console.log('\n完成。')
