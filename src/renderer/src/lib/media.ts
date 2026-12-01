/** 本地解析支持的后缀：拖拽、选择文件、菜单导入三处共用同一份 */
export const MEDIA_EXTS = [
  '.mp4',
  '.mov',
  '.mkv',
  '.avi',
  '.webm',
  '.flv',
  '.m4v',
  '.ts',
  '.mp3',
  '.m4a',
  '.wav',
  '.flac',
  '.aac',
  '.ogg',
  '.opus'
]

export function isMediaPath(p: string): boolean {
  const low = p.toLowerCase()
  return MEDIA_EXTS.some((e) => low.endsWith(e))
}
