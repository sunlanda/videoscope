import type { AppApi } from '@shared/types'
import { createMockApi } from './mock'

const native = (window as unknown as { api?: AppApi }).api

/** 桌面端走 preload 暴露的 IPC；在浏览器里预览时自动落到示例数据 */
export const isDesktop = !!native
export const api: AppApi = native ?? createMockApi()
