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
  const base = (s.baseUrl || '').replace(/\/$/, '')
  if (!base) throw new Error('未配置大模型地址')
  if (!s.apiKey && !isLocal(base)) throw new Error('未配置大模型 API Key')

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
        ...(s.apiKey ? { Authorization: `Bearer ${s.apiKey}` } : {})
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
