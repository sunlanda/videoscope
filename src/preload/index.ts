import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AppApi, DeepLinkInput, ModelDownloadState, ProgressEvent, TaskCreateInput } from '@shared/types'

const api: AppApi = {
  platform: process.platform,
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: (patch) => ipcRenderer.invoke('settings:save', patch)
  },
  dialog: {
    pickMedia: () => ipcRenderer.invoke('dialog:pickMedia'),
    pickDocs: () => ipcRenderer.invoke('dialog:pickDocs'),
    pickFile: (title, filters) => ipcRenderer.invoke('dialog:pickFile', title, filters),
    pickDir: () => ipcRenderer.invoke('dialog:pickDir'),
    pathForFile: (file: File) => {
      try {
        return webUtils.getPathForFile(file)
      } catch {
        return (file as unknown as { path?: string })?.path || ''
      }
    }
  },
  docs: {
    import: (paths) => ipcRenderer.invoke('docs:import', paths)
  },
  engines: {
    probe: (force) => ipcRenderer.invoke('engines:probe', force)
  },
  tasks: {
    list: () => ipcRenderer.invoke('tasks:list'),
    create: (inputs: TaskCreateInput[]) => ipcRenderer.invoke('tasks:create', inputs),
    cancel: (id) => ipcRenderer.invoke('tasks:cancel', id),
    retry: (id) => ipcRenderer.invoke('tasks:retry', id),
    remove: (id) => ipcRenderer.invoke('tasks:remove', id),
    clearFinished: () => ipcRenderer.invoke('tasks:clearFinished'),
    expand: (url) => ipcRenderer.invoke('tasks:expand', url),
    thumb: (id) => ipcRenderer.invoke('tasks:thumb', id),
    sourceFile: (id) => ipcRenderer.invoke('tasks:sourceFile', id),
    onEvent: (cb) => {
      const handler = (_e: unknown, payload: ProgressEvent) => cb(payload)
      ipcRenderer.on('tasks:event', handler)
      return () => ipcRenderer.removeListener('tasks:event', handler)
    }
  },
  transcripts: {
    list: () => ipcRenderer.invoke('transcripts:list'),
    get: (id) => ipcRenderer.invoke('transcripts:get', id),
    remove: (id) => ipcRenderer.invoke('transcripts:remove', id),
    rename: (id, title) => ipcRenderer.invoke('transcripts:rename', id, title),
    export: (id, format) => ipcRenderer.invoke('transcripts:export', id, format)
  },
  collections: {
    list: () => ipcRenderer.invoke('collections:list'),
    create: (name, description, persona) => ipcRenderer.invoke('collections:create', name, description, persona),
    update: (id, patch) => ipcRenderer.invoke('collections:update', id, patch),
    remove: (id) => ipcRenderer.invoke('collections:remove', id),
    addItems: (id, tids) => ipcRenderer.invoke('collections:addItems', id, tids),
    removeItem: (id, tid) => ipcRenderer.invoke('collections:removeItem', id, tid),
    buildIndex: (id) => ipcRenderer.invoke('collections:buildIndex', id),
    stats: (id) => ipcRenderer.invoke('collections:stats', id),
    onProgress: (cb) => {
      const handler = (_e: unknown, payload: { collectionId: string; ratio: number; message: string }) => cb(payload)
      ipcRenderer.on('index:progress', handler)
      return () => ipcRenderer.removeListener('index:progress', handler)
    }
  },
  chat: {
    ask: (input) => ipcRenderer.invoke('chat:ask', input)
  },
  llm: {
    listModels: (input) => ipcRenderer.invoke('llm:listModels', input),
    testChat: (input) => ipcRenderer.invoke('llm:testChat', input),
    testEmbed: (input) => ipcRenderer.invoke('llm:testEmbed', input)
  },
  models: {
    list: () => ipcRenderer.invoke('models:list'),
    download: (name) => ipcRenderer.invoke('models:download', name),
    onProgress: (cb) => {
      const handler = (_e: unknown, payload: ModelDownloadState) => cb(payload)
      ipcRenderer.on('models:progress', handler)
      return () => ipcRenderer.removeListener('models:progress', handler)
    }
  },
  shell: {
    openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
    showItemInFolder: (p) => ipcRenderer.invoke('shell:showItemInFolder', p),
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url)
  },
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    storage: () => ipcRenderer.invoke('app:storage'),
    downloadDir: () => ipcRenderer.invoke('app:downloadDir'),
    cleanCache: () => ipcRenderer.invoke('app:cleanCache'),
    onDeepLink: (cb) => {
      const handler = (_e: unknown, payload: DeepLinkInput) => cb(payload)
      ipcRenderer.on('app:deepLink', handler)
      return () => ipcRenderer.removeListener('app:deepLink', handler)
    },
    onMenuImport: (cb) => {
      const handler = (_e: unknown, paths: string[]) => cb(paths)
      ipcRenderer.on('menu:import', handler)
      return () => ipcRenderer.removeListener('menu:import', handler)
    },
    openDocs: () => ipcRenderer.invoke('app:openDocs'),
    downloadExtension: () => ipcRenderer.invoke('app:downloadExtension'),
    openLogs: () => ipcRenderer.invoke('app:openLogs'),
    diagnostics: () => ipcRenderer.invoke('app:diagnostics'),
    reportError: (payload) => {
      try {
        void ipcRenderer.invoke('log:report', payload)
      } catch {}
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
