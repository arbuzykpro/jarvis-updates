import { Slim } from '../src/shared/slim'
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DataStore, findByText } from '../src/main/data'
import { AppError, spokenError } from '../src/main/errors'
import { greeting } from '../src/main/greeting'
import { sseData } from '../src/main/chat'
import { cleanTranscript } from '../src/main/listen'
import { request } from '../src/main/http'
import { matchName } from '../src/main/os'
import { SentenceSplitter, speakable } from '../src/main/sentences'
import { ToolBox } from '../src/main/toolbox'
import { allTools } from '../src/main/tools'
import { parseWebUrl } from '../src/main/tools/open_website'
import { encodeWav, Segmenter } from '../src/renderer/src/segmenter'
import { toAccelerator } from '../src/renderer/src/settings-panel'

const split = (text: string, size = 3) => {
  const s = new SentenceSplitter()
  const out: string[] = []
  for (let i = 0; i < text.length; i += size) out.push(...s.push(text.slice(i, i + size)))
  return [...out, ...s.flush()]
}

describe('sentences', () => {
  it('splits a stream without losing text', () => {
    const text = 'Good evening, sir. Dr. Smith called at 3.45 p.m. about the flat. Shall I ring back?'
    expect(split(text)).toEqual(['Good evening, sir.', 'Dr. Smith called at 3.45 p.m. about the flat.', 'Shall I ring back?'])
    expect(split(text, 1).join(' ')).toBe(text)
  })
  it('handles scripts without spaces', () => expect(split('你好先生。今天天气很好。')).toEqual(['你好先生。', '今天天气很好。']))
  it('starts long openings early at a comma', () => {
    const parts = split('The forecast for this afternoon in central London is rather gloomy indeed, with rain arriving at three and staying until late.')
    expect(parts).toHaveLength(2)
    expect(parts[0]).toMatch(/indeed,$/)
  })
  it('removes everything that should not be spoken', () =>
    expect(speakable('**Done** 😀 see [the site](https://x.com/a) or https://www.bbc.co.uk/news?x=1 `now`')).toBe('Done see the site or bbc.co.uk now'))
})

describe('transcripts', () => {
  it('drops silence and phantom phrases but keeps real ones', () => {
    expect(cleanTranscript({ text: ' ... ' })).toBe('')
    expect(cleanTranscript({ text: 'Thank you.', segments: [{ text: 'Thank you.', no_speech_prob: 0.5, avg_logprob: -0.4 }] })).toBe('')
    expect(cleanTranscript({ text: 'Thank you.', segments: [{ text: 'Thank you.', no_speech_prob: 0.01, avg_logprob: -0.2 }] })).toBe('Thank you.')
    expect(cleanTranscript({ text: 'x', segments: [{ text: 'noise', no_speech_prob: 0.9, avg_logprob: -1 }, { text: ' Open Spotify.', no_speech_prob: 0.02, avg_logprob: -0.2 }] })).toBe('Open Spotify.')
  })
})

describe('http', () => {
  const o = { service: 'Groq' as const, timeoutMs: 100 }
  it('retries temporary failures, then succeeds', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('x')).mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValueOnce(new Response('ok'))
    expect(await (await request('u', {}, { ...o, fetcher })).text()).toBe('ok')
  })
  it('does not retry a bad key or a long rate limit', async () => {
    const bad = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 401 }))
    await expect(request('u', {}, { ...o, fetcher: bad })).rejects.toMatchObject({ kind: 'auth' })
    expect(bad).toHaveBeenCalledTimes(1)
    const limited = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 429, headers: { 'retry-after': '90' } }))
    await expect(request('u', {}, { ...o, fetcher: limited })).rejects.toMatchObject({ kind: 'rate', retryAfter: 90 })
    expect(limited).toHaveBeenCalledTimes(1)
  })
  it('times out and can be cancelled', async () => {
    const hang: typeof fetch = (_u, init) => new Promise((_, no) => init!.signal!.addEventListener('abort', () => no(new Error('aborted'))))
    await expect(request('u', {}, { ...o, retries: 0, fetcher: hang })).rejects.toMatchObject({ kind: 'timeout' })
    const c = new AbortController()
    setTimeout(() => c.abort(new Error('stopped')), 10)
    await expect(request('u', {}, { ...o, timeoutMs: 5000, signal: c.signal, fetcher: hang })).rejects.toThrow('stopped')
  })
  it('reads server-sent events across chunk borders', async () => {
    const bytes = new TextEncoder().encode('data: {"a":"é"}\r\n\r\n: note\ndata: [DONE]\n\n')
    const body = new ReadableStream<Uint8Array>({ start(c) { bytes.forEach((b) => c.enqueue(Uint8Array.of(b))); c.close() } })
    const seen: string[] = []
    for await (const d of sseData(body)) seen.push(d)
    expect(seen).toEqual(['{"a":"é"}', '[DONE]'])
  })
  it('never puts technical detail in what is spoken', () => expect(spokenError(new AppError('auth', 'Groq', 'gsk_secret'), 'sir').message).not.toContain('gsk'))
})

describe('tools', () => {
  let data: DataStore
  let box: ToolBox
  const opened: string[] = []
  const go = async (name: string, args: unknown = {}) => JSON.parse(await box.run(name, JSON.stringify(args), new AbortController().signal))
  beforeEach(() => {
    data = new DataStore(mkdtempSync(join(tmpdir(), 'jarvis-')))
    box = new ToolBox(allTools, { data, openExternal: async (u) => void opened.push(u) })
  })
  it('loads every tool with a valid schema', () => {
    expect(box.specs().length).toBeGreaterThanOrEqual(20)
    for (const s of box.specs()) expect(s.parameters).toMatchObject({ type: 'object' })
    const size = JSON.stringify(box.specs()).length
    expect(size).toBeLessThan(19_500)
    // Groq counts every word within a minute, so it gets only what a question may need.
    for (const [question, most] of [['How are you?', 5200], ['Find the cheapest Quest 3 case in a shop', 6800], ['When I open Steam, turn the volume down', 9500]] as const) expect(JSON.stringify(new Slim(box.specs(), question).tools).length, question).toBeLessThan(most)
  })
  it('rejects unknown tools and invalid input', async () => {
    expect((await go('run_shell', { cmd: 'x' })).error).toBeTruthy()
    expect((await go('set_timer', { seconds: -5 })).error).toMatch(/Invalid input/)
    expect(JSON.parse(await box.run('set_timer', '{bad', new AbortController().signal)).error).toBeTruthy()
  })
  it('deletes only after the user answers in a later message', async () => {
    box.newUserMessage('add')
    await go('add_note', { text: 'Buy milk' })
    box.newUserMessage('delete the milk note')
    expect((await go('delete_note', { which: 'milk' })).status).toBe('confirmation_required')
    expect((await go('confirm_action', { approved: true })).error).toBeTruthy()
    expect(data.notes.get()).toHaveLength(1)
    box.newUserMessage('yes please')
    expect((await go('confirm_action', { approved: true })).result).toEqual({ deleted: 1 })
    expect(data.notes.get()).toHaveLength(0)
  })
  it('lets a request lapse after "no" or an unrelated message', async () => {
    await go('remember', { fact: 'Prefers tea' })
    for (const replies of [['no, leave it'], ['what time is it', 'yes']]) {
      box.newUserMessage('forget tea')
      await go('forget', { which: 'tea' })
      replies.forEach((r) => box.newUserMessage(r))
      expect((await go('confirm_action', { approved: true })).error).toBeTruthy()
    }
    expect(data.memories.get()).toHaveLength(1)
  })
  it('handles reminders and to-dos', async () => {
    expect((await go('set_reminder', { text: 'x', at: '2001-01-01T10:00' })).error).toMatch(/passed/)
    await go('set_timer', { seconds: 60, label: 'tea' })
    expect((await go('list_reminders'))[0]).toMatchObject({ kind: 'timer', text: 'tea' })
    await go('add_todo', { text: 'Call the bank' })
    expect(await go('complete_todo', { which: 'bank' })).toMatchObject({ ok: true, done: true })
  })
  it('opens only ordinary web addresses', () => {
    expect(parseWebUrl('bbc.co.uk').href).toBe('https://bbc.co.uk/')
    expect(parseWebUrl('localhost:3000').href).toBe('https://localhost:3000/')
    for (const bad of ['file:///c:/x.exe', 'javascript:alert(1)', 'ms-settings:privacy', 'https://a:b@x.com']) expect(() => parseWebUrl(bad)).toThrow()
  })
  it('matches application names sensibly', () => {
    const apps = ['Uninstall Spotify', 'Spotify', 'Visual Studio Code', 'Notepad', 'Notepad++'].map((name) => ({ name }))
    expect(matchName(apps, 'spotify')?.name).toBe('Spotify')
    expect(matchName(apps, 'studio code')?.name).toBe('Visual Studio Code')
    expect(matchName(apps, 'notepad')?.name).toBe('Notepad')
    expect(matchName(apps, 'photoshop')).toBeNull()
  })
})

describe('storage', () => {
  it('keeps a damaged file aside instead of crashing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jarvis-'))
    writeFileSync(join(dir, 'notes.json'), '{oops')
    expect(new DataStore(dir).notes.get()).toEqual([])
    expect(readdirSync(dir).some((f) => f.startsWith('notes.json.corrupt'))).toBe(true)
  })
  it('finds entries by words', () => expect(findByText([{ id: '1', text: 'Ring the dentist on Monday' }], 'monday dentist')).toHaveLength(1))
})

describe('listening', () => {
  const frame = new Float32Array(512).fill(0.1)
  const feed = (s: Segmenter, p: number, n: number, rms = 0.05) => { let last = null; for (let i = 0; i < n; i++) last = s.feed(frame, p, rms) ?? last; return last }
  it('records speech and stops after a pause', () => {
    const s = new Segmenter()
    s.setMode('listen')
    expect(feed(s, 0.05, 10)).toBeNull()
    expect(feed(s, 0.9, 30)).toEqual({ type: 'speech' })
    const end = feed(s, 0.05, 30)
    expect(end?.type).toBe('utterance')
  })
  it('ignores clicks, and gives up when nothing is said', () => {
    const s = new Segmenter()
    s.setMode('listen')
    feed(s, 0.9, 4)
    expect(feed(s, 0.05, 30)?.type).toBe('timeout')
    s.setMode('listen')
    expect(feed(s, 0.05, 300)?.type).toBe('timeout')
  })
  it('is interrupted only by clear, sustained speech', () => {
    const s = new Segmenter()
    s.setMode('barge')
    expect(feed(s, 0.6, 50)).toBeNull()
    expect(feed(s, 0.95, 50, 0.002)).toBeNull()
    expect(feed(s, 0.95, 12)).toEqual({ type: 'barge' })
  })
  it('writes a valid WAV header', () => {
    const b = Buffer.from(encodeWav(new Float32Array(100)))
    expect(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12)).toBe('RIFFWAVE')
    expect(b.readUInt32LE(24)).toBe(16000)
  })
})

it('greets by time of day and builds shortcuts', () => {
  expect(greeting('sir', new Date(2026, 0, 1, 9), 0)).toMatch(/^Good morning, sir/)
  const key = { key: 'j', code: 'KeyJ', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }
  expect(toAccelerator(key, 'win32')).toBe('CommandOrControl+Shift+J')
  expect(toAccelerator({ ...key, ctrlKey: false }, 'win32')).toBeNull()
})
