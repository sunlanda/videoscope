import { getSettings } from './settings'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatOptions {
  temperature?: number
  maxTokens?: number
  timeoutMs?: number
  model?: string
  signal?: AbortSignal
  /** 覆盖已保存的设置：设置页「测试」时用未保存的草稿值 */
  baseUrl?: string
  apiKey?: string
}

export interface ChatResult {
  content: string
  model: string
}

function isLocal(base: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost|0\.0\.0\.0)/i.test(base)
}

export function llmReady(): { ok: boolean; reason?: string; base?: string; model?: string } {
  const s = getSettings().llm
  if (!s.baseUrl) return { ok: false, reason: '未配置大模型地址（设置 → 问答模型）' }
  if (!s.apiKey && !isLocal(s.baseUrl)) {
    return { ok: false, reason: '未配置 API Key（设置 → 问答模型），或将地址指向本地 Ollama' }
  }
  return { ok: true, base: s.baseUrl.replace(/\/$/, ''), model: s.model }
}

/** OpenAI 兼容协议：OpenAI / DeepSeek / 通义 / Moonshot / Ollama / LM Studio 都能直连 */
export async function chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
  const s = getSettings().llm
  const base = (opts.baseUrl || s.baseUrl || '').replace(/\/$/, '')
  const key = opts.apiKey ?? s.apiKey
  if (!base) throw new Error('未配置大模型地址')
  if (!key && !isLocal(base)) throw new Error('未配置大模型 API Key')

  const model = opts.model || s.model
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 180_000)
  const onAbort = () => controller.abort()
  opts.signal?.addEventListener('abort', onAbort, { once: true })

  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: `Bearer ${key}` } : {})
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: opts.temperature ?? s.temperature ?? 0.2,
        max_tokens: opts.maxTokens ?? s.maxTokens ?? 1200,
        stream: false
      }),
      signal: controller.signal
    })
    if (!res.ok) {
      const text = await res.text()
      throw new Error(`模型服务返回 ${res.status}：${text.slice(0, 300)}`)
    }
    const data: any = await res.json()
    const content = data?.choices?.[0]?.message?.content ?? data?.message?.content ?? ''
    if (!content) throw new Error('模型返回为空')
    return { content: String(content).trim(), model }
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onAbort)
  }
}

export async function embedBatch(texts: string[], signal?: AbortSignal): Promise<{ vectors: number[][]; provider: string; dim: number }> {
  const s = getSettings().rag
  const base = (s.embedBase || '').replace(/\/$/, '')
  if (!base) throw new Error('未配置向量服务地址')
  if (!s.embedKey && !isLocal(base)) throw new Error('未配置向量服务 API Key')

  const out: number[][] = []
  const batchSize = 16
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize)
    const res = await fetch(`${base}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(s.embedKey ? { Authorization: `Bearer ${s.embedKey}` } : {})
      },
      body: JSON.stringify({ model: s.embedModel, input: batch }),
      signal
    })
    if (!res.ok) {
      const text = await res.text()
      throw new Error(`向量服务返回 ${res.status}：${text.slice(0, 240)}`)
    }
    const data: any = await res.json()
    const items = data?.data || []
    if (!items.length) throw new Error('向量服务返回空结果')
    items
      .sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0))
      .forEach((it: any) => out.push(it.embedding))
  }
  return { vectors: out, provider: s.embedProvider === 'ollama' ? 'ollama' : 'openai', dim: out[0]?.length || 0 }
}

export async function probeOllama(): Promise<{ ok: boolean; base: string; models?: string[]; error?: string }> {
  const s = getSettings().rag
  const base = (s.embedBase || 'http://127.0.0.1:11434/v1').replace(/\/v1\/?$/, '')
  try {
    const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(2500) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data: any = await res.json()
    return { ok: true, base, models: (data.models || []).map((m: any) => m.name) }
  } catch (e: any) {
    return { ok: false, base, error: e?.message || '未运行' }
  }
}

/* --------------------------- 设置页：探测与测试 --------------------------- */

/** 把底层网络错误翻译成人话 */
function friendly(e: unknown): string {
  const msg = String((e as { message?: string })?.message || e || '未知错误')
  if (/abort/i.test(msg) || /timeout/i.test(msg)) return '请求超时，接口 25 秒内没响应'
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN/i.test(msg)) return '连不上接口，检查地址、网络或代理'
  return msg
}

/**
 * 拉模型列表。优先 OpenAI 兼容的 GET /models；
 * 地址以 /v1 结尾时再兜底 Ollama 原生的 GET /api/tags。
 */
export async function listModels(input?: { baseUrl?: string; apiKey?: string }): Promise<{
  ok: boolean
  models: string[]
  error?: string
}> {
  const s = getSettings()
  const base = (input?.baseUrl || s.llm.baseUrl || s.rag.embedBase || '').replace(/\/$/, '')
  const key = input?.apiKey ?? s.llm.apiKey ?? s.rag.embedKey
  if (!base) return { ok: false, models: [], error: '先填接口地址' }

  const candidates = [`${base}/models`]
  const root = base.replace(/\/v1$/i, '')
  if (root !== base) candidates.push(`${root}/api/tags`)

  let lastError = ''
  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        signal: AbortSignal.timeout(8000)
      })
      if (!res.ok) {
        lastError = res.status === 401 || res.status === 403 ? 'API Key 无效或没有权限' : `接口返回 ${res.status}`
        continue
      }
      const data: any = await res.json()
      let raw: unknown[] = []
      if (Array.isArray(data?.data)) raw = data.data.map((m: any) => m?.id)
      else if (Array.isArray(data?.models)) raw = data.models.map((m: any) => m?.name)

      const models = [...new Set(raw.filter((x): x is string => typeof x === 'string' && !!x))].sort()
      if (models.length) return { ok: true, models }
      lastError = '接口通了，但没返回模型列表'
    } catch (e) {
      lastError = friendly(e)
    }
  }
  return { ok: false, models: [], error: lastError }
}

/** 用未保存的草稿值发一条最小对话，确认问答模型真的能回 */
export async function testChat(input: { baseUrl: string; apiKey: string; model: string }): Promise<{
  ok: boolean
  latencyMs?: number
  detail?: string
  error?: string
}> {
  if (!input.model) return { ok: false, error: '先选择或填写模型' }
  const started = Date.now()
  try {
    const r = await chat([{ role: 'user', content: '只回复两个字：可用' }], {
      baseUrl: input.baseUrl,
      apiKey: input.apiKey,
      model: input.model,
      maxTokens: 24,
      temperature: 0,
      timeoutMs: 25_000
    })
    return { ok: true, latencyMs: Date.now() - started, detail: r.content.slice(0, 40) }
  } catch (e) {
    return { ok: false, latencyMs: Date.now() - started, error: friendly(e) }
  }
}

/** embed 一个短句，确认向量模型可用并拿到维度 */
export async function testEmbed(input: { baseUrl: string; apiKey: string; model: string }): Promise<{
  ok: boolean
  latencyMs?: number
  detail?: string
  error?: string
}> {
  const base = (input.baseUrl || '').replace(/\/$/, '')
  if (!base) return { ok: false, error: '先填接口地址' }
  if (!input.model) return { ok: false, error: '先选择或填写向量模型' }

  const started = Date.now()
  try {
    const res = await fetch(`${base}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(input.apiKey ? { Authorization: `Bearer ${input.apiKey}` } : {})
      },
      body: JSON.stringify({ model: input.model, input: ['连接测试'] }),
      signal: AbortSignal.timeout(25_000)
    })
    if (!res.ok) {
      const text = await res.text()
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: `服务返回 ${res.status}：${text.slice(0, 160)}`
      }
    }
    const data: any = await res.json()
    const vec = data?.data?.[0]?.embedding
    if (!Array.isArray(vec) || !vec.length) {
      return { ok: false, latencyMs: Date.now() - started, error: '返回里没有向量数据' }
    }
    return { ok: true, latencyMs: Date.now() - started, detail: `向量维度 ${vec.length}` }
  } catch (e) {
    return { ok: false, latencyMs: Date.now() - started, error: friendly(e) }
  }
}
