import Anthropic from '@anthropic-ai/sdk'
import models from '../../config/models.json'
import { MORE, Slim } from '../shared/slim'
import { SERVICE_NAMES, type AiName } from '../shared/types'
import { AppError } from './errors'
import { readWithin, request, sleep } from './http'
import { chatModels, limits } from './limits'
import { baseUrl, report } from './services'
import type { ToolBox } from './toolbox'
import { SAVED } from './workshop'

export interface ToolCall { id: string; name: string; arguments: string }
export type ChatMessage =
  | { role: 'user'; content: string }
  /** `native` is the reply exactly as the service sent it. Some services insist on getting it back unchanged. */
  | { role: 'assistant'; content: string; calls?: ToolCall[]; native?: unknown }
  | { role: 'tool'; id: string; name: string; content: string }
export interface ToolSpec { name: string; description: string; parameters: Record<string, unknown> }
/** `stable` never changes during a conversation, `situation` does. */
export interface Instructions { stable: string; situation: string }
export interface ChatRequest { key: string; system: Instructions; messages: ChatMessage[]; tools: ToolSpec[]; mayUseTools: boolean; signal: AbortSignal; /** Work in the background that writes long files and may wait longer. */ long?: boolean; /** What the user has added in the meantime. */ more?: () => string[] }
type Part = { text: string } | { calls: ToolCall[]; native?: unknown }

const STREAMS: Record<AiName, (r: ChatRequest) => AsyncGenerator<Part>> = {
  claude: streamClaude,
  openai: streamOpenAi,
  groq: (r) => streamCompatible('groq', r),
  gemini: (r) => streamCompatible('gemini', r),
  nvidia: (r) => streamCompatible('nvidia', r),
  openrouter: (r) => streamCompatible('openrouter', r)
}
export const streamChat = (ai: AiName, r: ChatRequest): AsyncGenerator<Part> => STREAMS[ai](r)

/** Called when he has to wait for a service, so that the user knows why. */
export const patience = { tell: (_service: string, _seconds: number): void => {}, forget: (): void => limits.forget(), /** Whether another AI could take over, so that waiting makes no sense. */ spare: (): boolean => false }
/** Their free models come and go, so a model that does not answer hands over to the next one. */
export const shaky = (service: AppError['service']): boolean => service === 'NVIDIA' || service === 'OpenRouter'
const TIRED_MS = 45_000
/** Every model has a limit of its own. When one has reached it the next takes over, and when all have, he waits up to `most` seconds. */
export async function inTurn<T>(service: AppError['service'], list: string[], signal: AbortSignal, send: (model: string) => Promise<T>, most = 40): Promise<T> {
  const end = Date.now() + most * 1000
  let failed: AppError | null = null
  for (;;) {
    for (const model of list) {
      if (limits.until(model) > Date.now()) continue
      try { return await send(model) } catch (error) {
        if (error instanceof AppError && shaky(service) && (error.kind === 'server' || error.kind === 'timeout' || (error.kind === 'unknown' && /^40[04] /.test(error.detail)))) {
          failed = error
          console.warn(`[ai] ${service} ${model}: ${error.kind} ${error.detail.slice(0, 3)}`)
          limits.rest(model, Date.now() + TIRED_MS)
          continue
        }
        if (!(error instanceof AppError) || error.kind !== 'rate') throw error
        limits.rest(model, Date.now() + (error.retryAfter || 15) * 1000)
      }
    }
    if (failed) throw failed
    const next = Math.min(...list.map((m) => limits.until(m))), wait = next - Date.now()
    if (next > end) throw new AppError('rate', service, '', Math.ceil(wait / 1000))
    if (wait > 3000) patience.tell(service, Math.ceil(wait / 1000))
    await sleep(Math.max(0, wait) + 250, signal)
  }
}
export { chatModels }
/** The models think in different ways, and each refuses the settings of the other. */
export const groqThinking = (model: string, effort = models.chat.groq.effort): Record<string, unknown> => model.startsWith('qwen/') ? { reasoning_effort: 'none', reasoning_format: 'hidden' } : { reasoning_effort: effort, include_reasoning: false }
/** How each of the free models is told to think briefly, or longer for `deep` work. */
export function freeThinking(ai: 'nvidia' | 'openrouter', model: string, deep = false): Record<string, unknown> {
  if (ai === 'openrouter') return { reasoning: /glm|intellect/.test(model) ? { effort: deep ? 'high' : 'low', exclude: true } : { enabled: deep, exclude: true } }
  if (model.startsWith('z-ai/')) return { reasoning_effort: deep ? 'high' : 'low', chat_template_kwargs: { clear_thinking: true } }
  return { chat_template_kwargs: { enable_thinking: deep } }
}
/** Leaves out reasoning that a model writes in front of its answer. */
export function withoutThoughts(): { push(text: string): string; end(): string } {
  let head = '', watching = true
  return {
    push(text) {
      if (!watching) return text
      head += text
      const start = head.trimStart()
      if (start.length < 7 && '<think>'.startsWith(start)) return ''
      const close = head.indexOf('</think>')
      if (start.startsWith('<think>') && close < 0) return ''
      watching = false
      return start.startsWith('<think>') ? head.slice(close + 8).trimStart() : head
    },
    end: () => watching && !head.trimStart().startsWith('<think>') ? head : ''
  }
}
const GROQ_HISTORY = 2600

/** Groq counts everything that is sent again. What is safely in a file, or was read a while ago, need not go along each time. */
export function lighten(messages: ChatMessage[]): void {
  const newest = messages.findLastIndex((m) => m.role === 'assistant')
  messages.forEach((m, i) => {
    if (m.role === 'tool' && i < messages.length - 2 && m.content.length > 600) m.content = `${m.content.slice(0, 300)}… (read it again if you need it)`
    if (m.role !== 'assistant' || !Array.isArray(m.native)) return
    for (const { function: fn } of m.native as CompatibleCall[]) {
      let input: Record<string, unknown> | null
      try { input = JSON.parse(fn.arguments) } catch { input = null }
      // A call that was cut off would make the service refuse the whole conversation.
      if (!input || typeof input !== 'object') fn.arguments = '{}'
      // The newest stays whole, so that the model does not take the note for the way to write files.
      else if (i !== newest && typeof input.content === 'string' && input.content.length > 200) fn.arguments = JSON.stringify({ ...input, content: SAVED })
    }
  })
}

/** Lets the model answer and use tools until it is finished. Text is handed over as it arrives. */
export async function converse(ai: AiName, r: Omit<ChatRequest, 'mayUseTools' | 'tools'>, box: ToolBox, rounds: number, onText: (text: string) => void, onPause: () => void, onTool: (name: string) => void = () => {}): Promise<void> {
  const all = box.specs()
  const slim = ai === 'groq' ? new Slim(all, r.messages.slice(-3).map((m) => m.content).join('\n')) : null
  if (slim) while (r.messages.length > 1 && r.messages.reduce((n, m) => n + m.content.length, 0) > GROQ_HISTORY) r.messages.shift()
  let retried = 0
  for (let round = 0; round < rounds; round++) {
    let content = ''
    let used: { calls: ToolCall[]; native?: unknown } | null = null
    try {
      // In the last round tools are not allowed, so the model has to answer.
      for await (const part of streamChat(ai, { ...r, ...(slim ? { system: { ...r.system, stable: slim.instructions(r.system.stable) } } : {}), tools: slim?.tools ?? all, mayUseTools: round < rounds - 1 })) {
        if ('calls' in part) { used = part; continue }
        content += part.text
        onText(part.text)
      }
    } catch (error) {
      // The next question goes to another AI until this one can answer again.
      if (error instanceof AppError && (error.kind === 'credit' || (error.kind === 'rate' && chatModels(ai).length === 1))) for (const model of chatModels(ai)) limits.rest(model, Date.now() + (error.kind === 'credit' ? 3600 : error.retryAfter || 60) * 1000)
      // Groq rejects a malformed tool call from the model. One more attempt normally succeeds.
      if (retried < (r.long ? 4 : 1) && !content && error instanceof AppError && /tool_use_failed|tool call validation/i.test(error.detail)) { retried++; slim?.unlock(error.detail); if (r.long) r.messages.push({ role: 'user', content: 'Your last call was cut off or malformed. Write shorter parts, with append for the rest.' }); continue }
      throw error
    }
    onPause()
    if (!used) return
    r.messages.push({ role: 'assistant', content, calls: used.calls, native: used.native })
    for (const call of used.calls) {
      if (slim && call.name === MORE) { r.messages.push({ role: 'tool', id: call.id, name: call.name, content: slim.unlock(call.arguments) }); continue }
      onTool(call.name)
      const result = await box.run(call.name, call.arguments, r.signal)
      r.signal.throwIfAborted()
      r.messages.push({ role: 'tool', id: call.id, name: call.name, content: result })
    }
    for (const wish of r.more?.() ?? []) r.messages.push({ role: 'user', content: `The user adds, while you work: "${wish}"` })
    if (r.long && ai === 'groq') lighten(r.messages)
  }
}

// --- Groq, Gemini, NVIDIA and OpenRouter share the same format ---

interface CompatibleCall { id: string; type: 'function'; function: { name: string; arguments: string }; [extra: string]: unknown }

async function* streamCompatible(ai: 'groq' | 'gemini' | 'nvidia' | 'openrouter', r: ChatRequest): AsyncGenerator<Part> {
  const config = models.chat[ai]
  const service = SERVICE_NAMES[ai]
  const free = ai === 'nvidia' || ai === 'openrouter' ? ai : null, thoughts = free ? withoutThoughts() : null
  let used = config.model
  const response = await inTurn(service, chatModels(ai, r.long), r.signal, (model) => request((used = model) && `${baseUrl(ai)}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${r.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [{ role: 'system', content: `${r.system.stable}\n\n${r.system.situation}` }, ...r.messages.map((m) => m.role === 'user' ? m
        : m.role === 'tool' ? { role: 'tool', tool_call_id: m.id, name: m.name, content: m.content }
        : { role: 'assistant', content: m.content || null, ...(m.native ? { tool_calls: m.native } : {}) })],
      ...(r.tools.length ? { tools: r.tools.map((t) => ({ type: 'function', function: t })), tool_choice: r.mayUseTools ? 'auto' : 'none' } : {}),
      stream: true,
      [free ? 'max_tokens' : 'max_completion_tokens']: r.long ? config.longTokens : config.maxTokens,
      ...(free ? { ...freeThinking(free, model, r.long), stream_options: { include_usage: true } } : ai === 'groq' ? { ...groqThinking(model, r.long ? 'medium' : undefined), temperature: r.long ? 0.3 : 0.6 } : { reasoning_effort: r.long ? 'medium' : config.effort })
    })
  }, { service, timeoutMs: free && !r.long ? 20_000 : free ? 60_000 : 30_000, ...(free ? { retries: 0 } : {}), signal: r.signal, handOver: true }), patience.spare() ? 8 : r.long ? 300 : undefined)

  const calls: CompatibleCall[] = []
  let tokens = 0
  for await (const data of sseData(response.body, service)) {
    if (data === '[DONE]') break
    const chunk = parse(data) as { error?: unknown; usage?: { total_tokens?: number } | null; x_groq?: { usage?: { total_tokens?: number } }; choices?: { delta?: { content?: string; tool_calls?: (Partial<CompatibleCall> & { index?: number })[] } }[] } | null
    if (!chunk) continue
    tokens = chunk.usage?.total_tokens ?? chunk.x_groq?.usage?.total_tokens ?? tokens
    if (chunk.error && free) {
      limits.rest(used, Date.now() + TIRED_MS)
      throw new AppError((chunk.error as { code?: unknown }).code === 429 ? 'rate' : 'server', service, JSON.stringify(chunk.error).slice(0, 600))
    }
    if (chunk.error) throw new AppError('unknown', service, JSON.stringify(chunk.error).slice(0, 600))
    const delta = chunk.choices?.[0]?.delta
    const text = thoughts && delta?.content ? thoughts.push(delta.content) : delta?.content
    if (text) yield { text }
    for (const { index, id, type: _, function: fn, ...extra } of delta?.tool_calls ?? []) {
      let i = index ?? calls.length
      // Several complete calls may arrive under the same index.
      if (id && calls[i]?.id && calls[i]!.id !== id) i = calls.length
      const call = (calls[i] ??= { id: '', type: 'function', function: { name: '', arguments: '' } })
      // Gemini attaches a signature that has to be returned with the call.
      Object.assign(call, extra)
      if (id) call.id = id
      if (fn?.name) call.function.name = fn.name
      if (fn?.arguments) call.function.arguments += fn.arguments
    }
  }
  const rest = thoughts?.end()
  if (rest) yield { text: rest }
  limits.used(service, used, tokens)
  const complete = calls.filter((c) => c?.function.name)
  complete.forEach((c, i) => { c.id ||= `call_${i}`; c.function.arguments ||= '{}' })
  if (complete.length) yield { calls: complete.map((c) => ({ id: c.id, name: c.function.name, arguments: c.function.arguments })), native: complete }
}

// --- OpenAI: tools need the Responses API ---

interface OutputItem { type: string; call_id?: string; name?: string; arguments?: string }

async function* streamOpenAi(r: ChatRequest): AsyncGenerator<Part> {
  const config = models.chat.openai
  const response = await request(`${baseUrl('openai')}/responses`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${r.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.model,
      instructions: `${r.system.stable}\n\n${r.system.situation}`,
      input: r.messages.flatMap((m): unknown[] => m.role === 'tool' ? [{ type: 'function_call_output', call_id: m.id, output: m.content }]
        : m.role === 'assistant' && Array.isArray(m.native) ? m.native : [{ role: m.role, content: m.content }]),
      ...(r.tools.length ? { tools: r.tools.map((t) => ({ type: 'function', ...t, strict: false })), tool_choice: r.mayUseTools ? 'auto' : 'none' } : {}),
      reasoning: { effort: r.long ? 'medium' : config.effort },
      max_output_tokens: r.long ? config.longTokens : config.maxTokens,
      // Nothing is kept at OpenAI, so the reasoning travels with the conversation instead.
      store: false,
      include: ['reasoning.encrypted_content'],
      stream: true
    })
  }, { service: 'OpenAI', timeoutMs: 30_000, signal: r.signal })

  const items: OutputItem[] = []
  for await (const data of sseData(response.body, 'OpenAI')) {
    const event = parse(data) as { type?: string; delta?: string; item?: OutputItem; message?: string; response?: { usage?: { total_tokens?: number }; error?: { message?: string } } } | null
    if (event?.type === 'response.output_text.delta' && event.delta) yield { text: event.delta }
    else if (event?.type === 'response.output_item.done' && event.item) items.push(event.item)
    else if (event?.type === 'response.failed' || event?.type === 'error') throw new AppError('server', 'OpenAI', (event.response?.error?.message ?? event.message ?? '').slice(0, 300))
    else if (event?.type === 'response.completed' || event?.type === 'response.incomplete') { limits.used('OpenAI', config.model, event.response?.usage?.total_tokens ?? 0); break }
  }
  const calls = items.filter((i) => i.type === 'function_call' && i.call_id && i.name)
  if (calls.length) yield { calls: calls.map((c) => ({ id: c.call_id!, name: c.name!, arguments: c.arguments || '{}' })), native: items }
}

// --- Claude ---

export const claudeClient = (key: string) => new Anthropic({ apiKey: key, authToken: null, baseURL: baseUrl('claude'), maxRetries: 2, timeout: 60_000, logLevel: 'off' })

/** Claude wants the user to speak first, and all tool results of one round in a single message. */
export function toClaude(messages: ChatMessage[]): Anthropic.Beta.BetaMessageParam[] {
  const out: Anthropic.Beta.BetaMessageParam[] = []
  for (const m of messages.slice(Math.max(0, messages.findIndex((x) => x.role === 'user')))) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content })
    else if (m.role === 'assistant') out.push({ role: 'assistant', content: m.native ? (m.native as Anthropic.Beta.BetaContentBlockParam[]) : m.content })
    else {
      const result: Anthropic.Beta.BetaToolResultBlockParam = { type: 'tool_result', tool_use_id: m.id, content: m.content }
      const last = out.at(-1)
      if (last?.role === 'user' && Array.isArray(last.content)) last.content.push(result)
      else out.push({ role: 'user', content: [result] })
    }
  }
  return out
}

async function* streamClaude(r: ChatRequest): AsyncGenerator<Part> {
  const config = models.chat.claude
  try {
    const stream = claudeClient(r.key).beta.messages.stream({
      model: config.model,
      max_tokens: r.long ? config.longTokens : config.maxTokens,
      output_config: { effort: r.long ? 'medium' : config.effort as 'low' },
      // If a safety check declines a harmless request, a suitable other Claude model answers instead.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: r.system.stable, cache_control: { type: 'ephemeral' } }, { type: 'text', text: r.system.situation }],
      messages: toClaude(r.messages),
      ...(r.tools.length ? {
        tools: r.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Beta.BetaTool.InputSchema, eager_input_streaming: true })),
        tool_choice: { type: r.mayUseTools ? 'auto' as const : 'none' as const }
      } : {})
    }, { signal: r.signal })
    let spoke = false
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') { spoke = true; yield { text: event.delta.text } }
    }
    const reply = await stream.finalMessage()
    report('Claude', null)
    limits.used('Claude', config.model, reply.usage.input_tokens + reply.usage.output_tokens)
    if (reply.stop_reason === 'refusal' && !spoke) throw new AppError('unknown', 'Claude', 'declined')
    const calls = reply.content.flatMap((b) => b.type === 'tool_use' ? [{ id: b.id, name: b.name, arguments: JSON.stringify(b.input) }] : [])
    if (reply.stop_reason === 'tool_use' && calls.length) yield { calls, native: reply.content }
  } catch (error) {
    throw claudeError(error, r.signal)
  }
}

export function claudeError(error: unknown, signal?: AbortSignal): unknown {
  if (signal?.aborted) return signal.reason
  if (!(error instanceof Anthropic.AnthropicError)) return error
  const make = (kind: AppError['kind'], detail = '', wait = 0) => { report('Claude', kind); return new AppError(kind, 'Claude', detail, wait) }
  if (error instanceof Anthropic.APIConnectionTimeoutError) return make('timeout')
  if (error instanceof Anthropic.APIConnectionError) return make('offline')
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return make('auth')
  if (error instanceof Anthropic.RateLimitError) return make('rate', '', Number(error.headers?.get('retry-after')) || 0)
  if (error instanceof Anthropic.InternalServerError) return make('server')
  if (error instanceof Anthropic.APIError) return make(/credit balance/i.test(error.message) ? 'credit' : 'unknown', `${error.status ?? ''} ${error.message}`.slice(0, 600))
  return make('unknown', error.message.slice(0, 300))
}

/** Asks for the model's description: free, and proves that the key can use it. */
export async function checkAi(ai: AiName, key: string): Promise<void> {
  if (ai === 'claude') {
    try { await claudeClient(key).models.retrieve(models.chat.claude.model, {}, { timeout: 10_000, maxRetries: 1 }) } catch (error) { throw claudeError(error) }
    report('Claude', null)
    return
  }
  // Anyone may read their lists of models, so only a real question or the account shows whether the key is right.
  if (ai === 'nvidia') {
    let failed: unknown
    // Any model will do, also one that is resting. A full one proves that the key is right.
    for (const model of chatModels(ai)) {
      try {
        await request(`${baseUrl(ai)}/chat/completions`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: 'user', content: 'Hi' }] }) }, { service: 'NVIDIA', timeoutMs: 15_000, retries: 0, handOver: true })
        return
      } catch (error) {
        if (error instanceof AppError && error.kind === 'rate') return
        if (error instanceof AppError && ['auth', 'credit', 'offline'].includes(error.kind)) throw error
        failed = error
      }
    }
    throw failed
  }
  await request(ai === 'openrouter' ? `${baseUrl(ai)}/key` : `${baseUrl(ai)}/models/${models.chat[ai].model}`, { headers: { Authorization: `Bearer ${key}` } }, { service: SERVICE_NAMES[ai], timeoutMs: 10_000, retries: 1 })
}

const parse = (data: string): unknown => { try { return JSON.parse(data) } catch { return null } }

export async function* sseData(body: ReadableStream<Uint8Array> | null, service: AppError['service'] = 'Groq'): AsyncGenerator<string> {
  if (!body) throw new AppError('server', service, 'empty body')
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await readWithin(reader.read(), 30_000, service)
      buffer += done ? decoder.decode() + '\n' : decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) if (line.startsWith('data:')) yield line.slice(5).trim()
      if (done) return
    }
  } catch (error) {
    if (error instanceof TypeError) throw new AppError('offline', service)
    throw error
  } finally {
    void reader.cancel().catch(() => {})
  }
}
