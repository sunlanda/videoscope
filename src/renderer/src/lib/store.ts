import { create } from 'zustand'
import type {
  AppSettings,
  ChatAnswer,
  ChatTurn,
  Collection,
  EngineProbe,
  MediaTask,
  ProgressEvent,
  TaskCreateInput,
  ThemeName,
  Transcript
} from '@shared/types'
import { createDefaultSettings } from '@shared/defaults'
import { api } from './api'

export type PageKey = 'local' | 'online' | 'library' | 'kb' | 'settings'

export interface ToastItem {
  id: number
  type: 'ok' | 'error' | 'info'
  text: string
}

interface AppState {
  ready: boolean
  page: PageKey
  /** 侧栏折叠状态，与本主题一样存 localStorage（不进 settings.json，不触发"未保存更改"） */
  sidebarCollapsed: boolean
  toggleSidebar: () => void
  settings: AppSettings
  engines: EngineProbe | null
  tasks: MediaTask[]
  transcripts: Transcript[]
  collections: Collection[]
  activeCollectionId: string | null
  toasts: ToastItem[]
  /** 文稿查看器 */
  viewer: Transcript | null

  init: () => Promise<void>
  setPage: (p: PageKey) => void
  setTheme: (t: ThemeName) => void
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>
  refreshTasks: () => Promise<void>
  refreshLibrary: () => Promise<void>
  refreshCollections: () => Promise<void>
  setActiveCollection: (id: string | null) => void
  createTasks: (inputs: TaskCreateInput[]) => Promise<MediaTask[]>
  toast: (text: string, type?: ToastItem['type']) => void
  dismissToast: (id: number) => void
  probe: (force?: boolean) => Promise<void>
  applyChatAnswer: (collectionId: string, answer: ChatAnswer) => void
  openViewer: (id: string) => Promise<void>
  closeViewer: () => void
}

let toastSeq = 1
/** StrictMode 下 effect 会跑两次，初始化只允许一次 */
let initialized = false

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  page: 'local',
  sidebarCollapsed: (() => {
    try {
      return localStorage.getItem('vs-sidebar-collapsed') === '1'
    } catch {
      return false
    }
  })(),
  toggleSidebar: () => {
    const next = !get().sidebarCollapsed
    set({ sidebarCollapsed: next })
    try {
      localStorage.setItem('vs-sidebar-collapsed', next ? '1' : '0')
    } catch {}
  },
  settings: createDefaultSettings(),
  engines: null,
  tasks: [],
  transcripts: [],
  collections: [],
  activeCollectionId: null,
  toasts: [],
  viewer: null,

  init: async () => {
    if (initialized) return
    initialized = true

    let settings = get().settings
    try {
      settings = await api.settings.get()
      document.documentElement.dataset.theme = settings.theme || 'light'
      set({ settings })

      const [tasks, transcripts, collections] = await Promise.all([
        api.tasks.list(),
        api.transcripts.list(),
        api.collections.list()
      ])
      set({
        ready: true,
        tasks,
        transcripts,
        collections,
        activeCollectionId: collections[0]?.id || null
      })
    } catch (e: any) {
      // 主进程异常时也要让界面可用，否则会永远停在加载页
      set({ ready: true })
      get().toast(`初始化失败：${e?.message || e}`, 'error')
    }

    api.tasks.onEvent((e: ProgressEvent) => {
      const state = get()
      if (e.type === 'task:created' && e.task) {
        if (state.tasks.some((t) => t.id === e.task!.id)) return
        set({ tasks: [e.task, ...state.tasks] })
      } else if (e.type === 'task:update' && e.task) {
        set({
          tasks: state.tasks.map((t) =>
            t.id === e.task!.id ? { ...t, ...e.task!, logs: t.logs } : t
          )
        })
        if (e.task.status === 'done') void get().refreshLibrary()
      } else if (e.type === 'task:log' && e.log) {
        set({
          tasks: state.tasks.map((t) =>
            t.id === e.taskId ? { ...t, logs: [...t.logs, e.log!].slice(-300) } : t
          )
        })
      } else if (e.type === 'task:removed' && e.taskId) {
        set({ tasks: state.tasks.filter((t) => t.id !== e.taskId) })
      }
    })

    api.models.onProgress(() => {})

    // Chrome 插件通过 videoscope:// 唤起时，主进程已经建好任务，这里只负责切页面 + 提示
    api.app.onDeepLink((input) => {
      set({ page: 'online' })
      get().toast(`已加入队列：${input.title || input.url}`, 'ok')
      void get().refreshTasks()
    })

    void get().probe()
  },

  setPage: (page) => set({ page }),

  setTheme: (theme) => {
    document.documentElement.dataset.theme = theme
    set({ settings: { ...get().settings, theme } })
    void api.settings.save({ theme })
    try {
      localStorage.setItem('vs-theme', theme)
    } catch {}
  },

  saveSettings: async (patch) => {
    const next = await api.settings.save(patch)
    if (next.theme) document.documentElement.dataset.theme = next.theme
    set({ settings: next })
  },

  refreshTasks: async () => set({ tasks: await api.tasks.list() }),
  refreshLibrary: async () => set({ transcripts: await api.transcripts.list() }),
  refreshCollections: async () => {
    const collections = await api.collections.list()
    const active = get().activeCollectionId
    set({
      collections,
      activeCollectionId: collections.some((c) => c.id === active) ? active : collections[0]?.id || null
    })
  },

  setActiveCollection: (activeCollectionId) => set({ activeCollectionId }),

  createTasks: async (inputs) => {
    if (!inputs.length) return []
    const created = await api.tasks.create(inputs)
    return created
  },

  toast: (text, type = 'info') => {
    const id = toastSeq++
    set({ toasts: [...get().toasts, { id, type, text }] })
    setTimeout(() => get().dismissToast(id), 4200)
  },

  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  probe: async (force) => {
    try {
      set({ engines: await api.engines.probe(force) })
    } catch {
      /* 探测失败不阻塞主流程 */
    }
  },

  applyChatAnswer: (_collectionId, _answer) => {
    /* 问答状态在页面内维护，这里保留扩展位 */
  },

  openViewer: async (id) => {
    const t = await api.transcripts.get(id)
    if (t) set({ viewer: t })
  },

  closeViewer: () => set({ viewer: null })
}))

/* ----------------------------- 页面内部状态辅助 ----------------------------- */

export interface ChatState {
  turns: ChatTurn[]
  loading: boolean
  error?: string
}
