import fs from 'node:fs'
import path from 'node:path'
import type { Collection } from '@shared/types'
import { dirs, readJson, uid, writeJson } from './storage'

function storeFile(): string {
  return path.join(dirs().collections, 'index.json')
}

let cache: Collection[] | null = null

export function listCollections(): Collection[] {
  if (!cache) {
    cache = readJson<Collection[]>(storeFile(), [])
    cache.sort((a, b) => b.updatedAt - a.updatedAt)
  }
  return cache
}

function persist(): void {
  writeJson(storeFile(), cache || [])
}

export function getCollection(id: string): Collection | null {
  return listCollections().find((c) => c.id === id) || null
}

export function createCollection(name: string, description = '', persona = ''): Collection {
  const now = Date.now()
  const c: Collection = {
    id: uid('col_'),
    name: name.trim() || '未命名 IP 集',
    description,
    persona,
    transcriptIds: [],
    createdAt: now,
    updatedAt: now
  }
  listCollections().unshift(c)
  persist()
  return c
}

export function updateCollection(id: string, patch: Partial<Collection>): Collection | null {
  const c = getCollection(id)
  if (!c) return null
  Object.assign(c, patch, { id: c.id, createdAt: c.createdAt, updatedAt: Date.now() })
  persist()
  return c
}

export function removeCollection(id: string): void {
  cache = listCollections().filter((c) => c.id !== id)
  persist()
  const f = path.join(dirs().collections, `${id}.index.json`)
  try {
    if (fs.existsSync(f)) fs.unlinkSync(f)
  } catch {}
}

export function addItems(id: string, transcriptIds: string[]): Collection | null {
  const c = getCollection(id)
  if (!c) return null
  const set = new Set(c.transcriptIds)
  transcriptIds.forEach((t) => set.add(t))
  c.transcriptIds = [...set]
  c.updatedAt = Date.now()
  // 内容变了，旧索引失效
  if (c.index) {
    c.index = undefined
    const f = path.join(dirs().collections, `${id}.index.json`)
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f)
    } catch {}
  }
  persist()
  return c
}

export function removeItem(id: string, transcriptId: string): Collection | null {
  const c = getCollection(id)
  if (!c) return null
  c.transcriptIds = c.transcriptIds.filter((t) => t !== transcriptId)
  c.index = undefined
  c.updatedAt = Date.now()
  const f = path.join(dirs().collections, `${id}.index.json`)
  try {
    if (fs.existsSync(f)) fs.unlinkSync(f)
  } catch {}
  persist()
  return c
}
