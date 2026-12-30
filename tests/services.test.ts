import { mkdtempSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Agents, ROLES } from '../src/main/agents'
import { applyChange } from '../src/main/changes'
import { checkAi, converse, toClaude, type ChatMessage } from '../src/main/chat'
import { DataStore } from '../src/main/data'
import { briefing, buildFeed, type Facts } from '../src/main/feed'
import { cleanTranscript, listeners, transcribe, whisperPrompt } from '../src/main/listen'
import { health } from '../src/main/services'
import { checkVoiceId, checkVoiceKey, synthesize } from '../src/main/speak'
import { ToolBox } from '../src/main/toolbox'
import { allTools } from '../src/main/tools'
import { spokenNames } from '../src/main/tools/open_app'
import { AI_NAMES, changeSchema, defaultSettings, settingsSchema, type AiName, type KeyName } from '../src/shared/types'

interface Seen { url: string; headers: IncomingHttpHeaders; body: any; raw: string }
let server: Server
let seen: Seen[] = []
let refuse: (url: string) => [number, string] | null = () => null
const text = 'It is five, sir.'
const sse = (events: object[], named = false) => events.map((e) => `${named ? `event: ${(e as { type: string }).type}\n` : ''}data: ${JSON.stringify(e)}\n\n`).join('')
const claude = (blocks: object[], deltas: object[], stop: string) => sse([
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
  ...blocks.flatMap((b, index) => [{ type: 'content_block_start', index, content_block: b }, { type: 'content_block_delta', index, delta: deltas[index] }, { type: 'content_block_stop', index }]),
  { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }, { type: 'message_stop' }], true)
const call = '{"time_zone":"Asia/Karachi"}'

/** Speaks each service's own format: first a tool call, then an answer. */
function answer(url: string, body: any): string {
  const again = JSON.stringify(body).includes('Asia/Karachi')
  if (url.startsWith('/claude')) return again ? claude([{ type: 'text', text: '' }], [{ type: 'text_delta', text }], 'end_turn')
    : claude([{ type: 'thinking', thinking: '', signature: '' }, { type: 'tool_use', id: 't1', name: 'get_time', input: {} }], [{ type: 'signature_delta', signature: 'SIGNED' }, { type: 'input_json_delta', partial_json: call }], 'tool_use')
  if (url.startsWith('/openai')) return again ? sse([{ type: 'response.output_text.delta', delta: 'It is five, ' }, { type: 'response.output_text.delta', delta: 'sir.' }, { type: 'response.completed' }])
    : sse([{ type: 'response.output_item.done', item: { type: 'reasoning', id: 'r1', encrypted_content: 'SEALED' } }, { type: 'response.output_item.done', item: { type: 'function_call', id: 'f1', call_id: 'c1', name: 'get_time', arguments: call } }, { type: 'response.completed' }])
  return again ? sse([{ choices: [{ delta: { content: text } }] }]) + 'data: [DONE]\n\n'
    : sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'get_time', arguments: '' }, extra_content: { google: { thought_signature: 'SIGNED' } } }] } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: call } }] } }] }]) + 'data: [DONE]\n\n'
}

beforeAll(async () => {
  server = createServer((q, r) => {
    const parts: Buffer[] = []
    q.on('data', (d) => parts.push(d)).on('end', () => {
      const raw = Buffer.concat(parts).toString('latin1')
      const body = raw.startsWith('{') ? JSON.parse(raw) : {}
      const url = q.url!
      seen.push({ url, headers: q.headers, body, raw })
      const no = refuse(url)
      if (no) { r.writeHead(no[0], { 'content-type': 'application/json' }); r.end(no[1]); return }
      if (body.stream) { r.writeHead(200, { 'content-type': 'text/event-stream' }); r.end(answer(url, body)); return }
      r.setHeader('content-type', 'application/json')
      if (/chat\/completions/.test(url)) r.end(JSON.stringify({ choices: [{ message: { content: 'heard by gemini' } }] }))
      else if (/transcriptions|speech-to-text|asr/.test(url)) r.end(JSON.stringify({ text: `<|speaker:0|>heard by ${url.split('/')[1]}` }))
      else if (/tts|text-to-speech/.test(url)) r.end('SOUND')
      else r.end(JSON.stringify({ id: 'x', name: 'Test voice', title: 'Test voice' }))
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  process.env.JARVIS_TEST_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => { server.close(); delete process.env.JARVIS_TEST_API_URL })
beforeEach(() => { seen = []; refuse = () => null; health.clear() })

const store = () => new DataStore(mkdtempSync(join(tmpdir(), 'jarvis-')))
const context = () => ({ data: store(), openExternal: async () => {} })
const signal = new AbortController().signal
const has = (...names: KeyName[]) => ({ has: (n: KeyName) => names.includes(n), get: (n: KeyName) => names.includes(n) ? `key-${n}` : null })

describe.each(AI_NAMES)('%s', (ai: AiName) => {
  it('uses a tool, returns the result in the right form and answers', async () => {
    const messages: ChatMessage[] = [{ role: 'assistant', content: 'Good evening.' }, { role: 'user', content: 'What time is it in Karachi?' }]
    let said = ''
    await converse(ai, { key: 'KEY', system: { stable: 'STABLE', situation: 'NOW' }, messages, signal }, new ToolBox(allTools, context()), 4, (t) => { said += t }, () => {})
    expect(said).toBe(text)
    expect(seen).toHaveLength(2)
    const [first, second] = seen as [Seen, Seen]
    expect(first.headers.authorization).toBe('Bearer KEY')
    expect(first.raw).toMatch(/STABLE/)
    expect(first.raw).toMatch(/NOW/)
    expect(first.body.tools.length).toBeGreaterThan(ai === 'groq' ? 5 : 20)
    expect(second.raw).toMatch(/Asia\/Karachi/)
    // What the service signed or sealed has to come back unchanged.
    if (ai !== 'groq') expect(second.raw).toMatch(/SIGNED|SEALED/)
    if (ai === 'claude') {
      expect(first.body.messages[0].role).toBe('user')
      expect(second.body.messages.at(-1).content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 't1' })
      expect(second.body.messages.at(-2).content.map((b: { type: string }) => b.type)).toEqual(['thinking', 'tool_use'])
    }
    if (ai === 'openai') { expect(first.url).toBe('/openai/responses'); expect(first.body.store).toBe(false); expect(second.body.input.at(-1)).toMatchObject({ type: 'function_call_output', call_id: 'c1' }) }
    if (ai !== 'claude' && ai !== 'openai') expect(second.body.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c1' })
  })
  it('recognises a wrong key and an empty account', async () => {
    refuse = () => [401, '{"error":{"message":"no"}}']
    await expect(checkAi(ai, 'KEY')).rejects.toMatchObject({ kind: 'auth' })
    expect(health.size).toBe(1)
    refuse = () => ai === 'claude' ? [400, '{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low"}}'] : [402, '{}']
    await expect(checkAi(ai, 'KEY')).rejects.toMatchObject({ kind: 'credit' })
    refuse = () => null
    await checkAi(ai, 'KEY')
    expect(health.size).toBe(0)
  })
  it('can listen with whatever keys there are', async () => {
    const wav = new Uint8Array(100)
    for (const voice of ['elevenlabs', 'fish'] as const) {
      const keys = has(ai, voice)
      expect(await transcribe(ai, voice, keys, wav, signal)).toBe(`heard by ${['claude', 'nvidia', 'openrouter'].includes(ai) ? voice : ai}`)
    }
  })
})

describe('listening', () => {
  const wav = new Uint8Array(100)
  it('moves on when one service fails, and then prefers one that works', async () => {
    refuse = (url) => url.startsWith('/groq') ? [401, '{}'] : null
    expect(await transcribe('groq', 'fish', has('groq', 'fish'), wav, signal)).toBe('heard by fish')
    expect(listeners('groq', 'fish', has('groq', 'fish'))).toEqual(['fish', 'groq'])
  })
  it('explains what is missing', async () => {
    await expect(transcribe('claude', 'fish', has('claude'), wav, signal)).rejects.toMatchObject({ kind: 'missing-key' })
  })
  it('sends the model each service expects', async () => {
    for (const [ai, voice] of [['claude', 'fish'], ['claude', 'elevenlabs'], ['openai', 'fish']] as const) await transcribe(ai, voice, has(ai, voice), wav, signal)
    expect(seen[0]!.headers.model).toBe('transcribe-2-pro')
    expect(seen[1]!.raw).toMatch(/scribe_v3/)
    expect(seen[1]!.headers['xi-api-key']).toBe('key-elevenlabs')
    expect(seen[2]!.raw).toMatch(/gpt-transcribe/)
  })
  const field = (raw: string, name: string) => [...raw.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)/g)].filter((m) => m[1] === name).map((m) => m[2])
  const hints = { language: 'uk', names: ['Steam', 'Roblox'] } as const
  it('tells each service the language and the names, in its own way', async () => {
    for (const s of ['groq', 'openai', 'gemini'] as const) await transcribe(s, 'fish', has(s), wav, signal, { ...hints, names: [...hints.names] })
    for (const s of ['elevenlabs', 'fish'] as const) await transcribe('claude', s, has(s), wav, signal, { ...hints, names: [...hints.names] })
    const [groq, openai, gemini, eleven, fish] = seen.map((s) => s.raw)
    expect([field(groq!, 'model'), field(groq!, 'language'), field(groq!, 'prompt')]).toEqual([['whisper-large-v3'], ['uk'], ['JARVIS, Steam, Roblox.']])
    expect([field(openai!, 'languages[]'), field(openai!, 'keywords[]'), field(openai!, 'language')]).toEqual([['uk'], ['JARVIS', 'Steam', 'Roblox'], []])
    expect(gemini).toMatch(/uses Ukrainian.*Steam, Roblox/)
    expect(field(eleven!, 'language_code')).toEqual(['uk'])
    expect(eleven).not.toMatch(/Steam/)
    expect([field(fish!, 'language'), field(fish!, 'keyterms')]).toEqual([['uk'], ['JARVIS', 'Steam', 'Roblox']])
  })
  it('names no language when it is automatic, and tries without names when they are refused', async () => {
    let calls = 0
    refuse = () => calls++ ? null : [400, '{"error":{"message":"prompt too long"}}']
    expect(await transcribe('groq', 'fish', has('groq'), wav, signal, { language: 'auto', names: ['Steam'] })).toBe('heard by groq')
    expect(seen.map((s) => [field(s.raw, 'language'), field(s.raw, 'prompt')])).toEqual([[[], ['JARVIS, Steam.']], [[], []]])
  })
  it('keeps the prompt short, and ignores it when it is repeated from silence', () => {
    const prompt = whisperPrompt({ language: 'en', names: Array.from({ length: 200 }, (_, i) => `Program ${i}`) })
    expect(Buffer.byteLength(prompt)).toBeLessThanOrEqual(551)
    const said = (text: string, no_speech_prob: number) => cleanTranscript({ segments: [{ text, no_speech_prob, avg_logprob: -0.3 }] }, prompt)
    expect(said('Program 0, Program 1.', 0.4)).toBe('')
    expect(said('Дякую за перегляд!', 0.4)).toBe('')
    expect(said('Open Steam.', 0.4)).toBe('Open Steam.')
    expect(said('Set a timer for ten minutes.', 0.4)).toBe('Set a timer for ten minutes.')
  })
  it('picks the app names people say', () => {
    const app = (name: string, id = 'x') => ({ name, id })
    expect(spokenNames([app('Prism Launcher'), app('About', 'Microsoft.AutoGenerated.{1}'), app('7-Zip Help', 'a.chm'), app('Node.js website', 'https://nodejs.org'), app('Files (Ubuntu)'), app('Outlook (classic)'), app('Outlook'), app('MacroRecorder.exe'), app('Disk Cleanup', '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\cleanmgr.exe'), app('Steam')]))
      .toEqual(['Outlook', 'MacroRecorder', 'Steam', 'Prism Launcher', 'About'])
  })
})

describe('voices', () => {
  it('asks each service in its own way', async () => {
    await synthesize('elevenlabs', 'K', 'voice/1', 'Hello', signal)
    await synthesize('fish', 'K', 'v2', 'Hello', signal)
    expect(seen[0]!.url).toBe('/elevenlabs/v1/text-to-speech/voice%2F1?output_format=mp3_44100_128')
    expect(seen[0]!.headers['xi-api-key']).toBe('K')
    expect(seen[1]!.body).toMatchObject({ reference_id: 'v2', format: 'mp3' })
    expect(seen[1]!.headers.model).toBe('s3-pro')
  })
  it('tells a limited key, an empty account and a wrong voice apart', async () => {
    refuse = () => [401, '{"detail":{"status":"missing_permissions"}}']
    expect(await checkVoiceKey('elevenlabs', 'K')).toBe('Working')
    expect(await checkVoiceId('elevenlabs', 'K', 'v')).toMatch(/could not check/)
    refuse = () => [401, '{"detail":{"status":"quota_exceeded"}}']
    await expect(checkVoiceKey('elevenlabs', 'K')).rejects.toMatchObject({ kind: 'credit' })
    refuse = () => [404, '{"detail":{"status":"voice_not_found"}}']
    await expect(checkVoiceId('elevenlabs', 'K', 'v')).rejects.toMatchObject({ kind: 'voice' })
    refuse = () => null
    expect(await checkVoiceId('fish', 'K', 'v')).toBe('Found: Test voice')
  })
})

describe('tabs', () => {
  const agents = { start: () => null, stop: () => {} }
  const change = (data: DataStore, c: unknown) => applyChange(changeSchema.parse(c), data, agents, () => {})
  it('saves, edits and deletes', () => {
    const data = store()
    change(data, { do: 'todo.add', text: ' Call the bank ', dueAt: 5 })
    const [todo] = data.todos.get()
    expect(todo).toMatchObject({ text: 'Call the bank', dueAt: 5, done: false })
    change(data, { do: 'todo.set', id: todo!.id, done: true })
    expect(data.todos.get()[0]!.done).toBe(true)
    change(data, { do: 'note.save', text: 'one' })
    change(data, { do: 'note.save', text: 'two', id: data.notes.get()[0]!.id })
    expect(data.notes.get().map((n) => n.text)).toEqual(['two'])
    change(data, { do: 'workflow.save', name: 'W', steps: ['a'] })
    expect(data.workflows.get().at(-1)).toMatchObject({ name: 'W', steps: ['a'] })
    change(data, { do: 'todo.delete', id: todo!.id })
    expect(data.todos.get()).toEqual([])
    expect(change(data, { do: 'reminder.add', text: 'x', dueAt: 5 })).toMatch(/passed/)
    expect(data.revision).toBeGreaterThan(5)
  })
  it('refuses malformed changes', () => {
    for (const bad of [{ do: 'todo.add', text: '' }, { do: 'shell', text: 'x' }, { do: 'workflow.save', name: 'x', steps: [] }]) expect(changeSchema.safeParse(bad).success).toBe(false)
    for (const bad of ['x', 'https://evil.example/a/b', 'a/b/c', '../x']) expect(settingsSchema.shape.updateRepo.safeParse(bad).success).toBe(false)
    expect(settingsSchema.shape.updateRepo.safeParse('me/jarvis-updates').success).toBe(true)
  })
  it('keeps the settings of version 1.0.0', () => {
    const { ai: _a, voice: _v, disabledTools: _d, updateRepo: _u, ...old } = { ...defaultSettings, address: 'boss', muted: true }
    expect(settingsSchema.parse({ ...defaultSettings, ...old })).toMatchObject({ address: 'boss', muted: true, ai: 'groq', voice: 'fish' })
  })
})

describe('agents', () => {
  it('have only tools that exist and that cannot destroy anything', () => {
    const names = allTools.map((t) => t.name)
    for (const role of ROLES) for (const t of role.tools) { expect(names).toContain(t); expect(t).not.toMatch(/delete|forget|close|power|confirm|cancel/) }
  })
  it('work in the background and keep the result', async () => {
    const c = context()
    const agent = await new Promise<{ status: string; result: string; steps: string[] }>((finished) => {
      const agents = new Agents({ data: c.data, keys: has('groq'), settings: () => defaultSettings, tools: allTools, context: c, finished })
      expect(agents.start('system', 'What time is it in Karachi?')).toBeNull()
      expect(agents.start('system', 'again')).toMatch(/still working/)
      expect(agents.list().find((a) => a.id === 'system')!.status).toBe('working')
    })
    expect(agent).toMatchObject({ status: 'done', result: text, steps: ['get_time'] })
    expect(seen[0]!.body.tools.map((t: { function: { name: string } }) => t.function.name).sort()).toEqual(['get_time', 'media', 'open_app', 'system_status', 'volume'])
  })
  it('say what is missing without a key', () => {
    const c = context()
    expect(new Agents({ data: c.data, keys: has(), settings: () => defaultSettings, tools: allTools, context: c, finished: () => {} }).start('coding', 'x')).toMatch(/Groq key/)
  })
})

describe('feed', () => {
  const now = new Date(2026, 5, 1, 9).getTime()
  const facts: Facts = { now, todos: [], reminders: [], agents: [], update: { state: 'current', version: '1', next: '', percent: 0, message: '' }, cpu: 10, ram: 50, disk: 40, diskFreeGb: 100, online: true, weather: null, missing: [], declined: [] }
  it('always fills the panel with true statements', () => {
    expect(buildFeed(facts).length).toBeGreaterThanOrEqual(5)
    expect(briefing(facts, 'sir')).toMatch(/9:00|09:00/)
  })
  it('puts what matters first', () => {
    const feed = buildFeed({ ...facts, ram: 97, todos: [{ id: '1', text: 'Tax', done: false, createdAt: 0, dueAt: now - 1 }], missing: ['Groq key'] })
    expect(feed.slice(0, 3).map((f) => f.title)).toEqual(['Still needed: Groq key', '1 task overdue', 'Memory is 97% full'])
    expect(briefing({ ...facts, reminders: [{ id: 'r', kind: 'reminder', text: 'Dentist', dueAt: now + 2 * 3_600_000 }] }, 'sir')).toMatch(/Dentist, in 2 hours/)
    expect(briefing({ ...facts, reminders: [{ id: 'r', kind: 'reminder', text: 'Dentist', dueAt: now + (21 * 60 + 57) * 60_000 }] }, 'sir')).toMatch(/Dentist, in 21 hours and 57 minutes\./)
    expect(briefing({ ...facts, reminders: [{ id: 'r', kind: 'reminder', text: 'Dentist', dueAt: now + 5 * 60_000 }] }, 'sir')).toMatch(/Dentist, in 5 minutes\./)
  })
})

it('gives Claude all results of one round together', () => {
  const out = toClaude([{ role: 'user', content: 'x' }, { role: 'assistant', content: '', native: [] }, { role: 'tool', id: 'a', name: 'n', content: '1' }, { role: 'tool', id: 'b', name: 'n', content: '2' }])
  expect(out).toHaveLength(3)
  expect(out[2]!.content).toHaveLength(2)
})
