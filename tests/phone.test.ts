import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { DataStore } from '../src/main/data'
import { isPrivate, Phone } from '../src/main/phone'
import { readStatus } from '../src/main/tailscale'
import { defineTool, NeedsConfirmation } from '../src/main/toolbox'
import { keyBytes, readPairing, seal, unseal, unsealBytes } from '../src/shared/seal'
import { defaultSettings } from '../src/shared/types'

const PORT = 47829
const data = new DataStore(mkdtempSync(join(tmpdir(), 'jp-')))
const ran: string[] = []
let secret: string | null = null
let mediaOn = true
let screenOn = false
let remoteOn = false
let voiceOn = false
let filming = false
let flood = false
let videoOn: boolean | string = false
let stopped = 0
const films: ((kind: string, data: Buffer) => void)[] = []
const steered: unknown[] = []
const tool = (name: string, run: (i: any) => unknown) => defineTool({ name, description: '', input: z.object({ action: z.string().optional() }), run: async (i) => { ran.push(name); return run(i) } })
const phone = new Phone({
  data, version: '9', port: PORT, settings: () => ({ ...defaultSettings, remote: remoteOn }), remote: { handle: async (i: unknown) => { steered.push(i); return { ok: true } } } as any, enabled: () => mediaOn, screen: async () => { if (!screenOn) throw new Error('Switched off.'); return Buffer.from('picture') }, changed: () => {}, video: { get ready() { return videoOn }, where: async () => ({ id: 'a', width: 1920, height: 1080, source: '' }), start: async (_t: unknown, _w: unknown, take: any) => { if (videoOn === 'broken') return null; films.push(take); take('config', Buffer.from('c')); take('key', Buffer.from('k')); return { stop: () => { stopped++ } } } } as any, live: { alive: () => filming, open: () => { filming = true }, close: () => { filming = false }, next: async (after) => { if (!filming) throw new Error('The live screen was stopped on the computer.'); if (flood) return { seq: after + 1, jpeg: Buffer.from('film') }; if (after < 7) return { seq: 7, jpeg: Buffer.from('film') }; await new Promise((d) => setTimeout(d, 50)); return null }, mouse: () => ({ x: 0.5, y: 0.25 }), watch: () => [Buffer.from('before')] }, connected: () => { ran.push('connected') }, context: { data, openExternal: async () => {} },
  tools: [tool('media', () => ({ sent: 1 })), tool('see_screen', () => ({})), tool('power', () => new NeedsConfirmation('sleep', async () => { ran.push('REALLY'); return {} }))],
  speak: async (t) => { if (!voiceOn) throw new Error('Not here yet.'); return t === null ? null : new TextEncoder().encode(t) },
  secret: { load: () => secret, save: (key) => { secret = key } }
})
let key = new Uint8Array()
const post = (body: string, headers = {}) => fetch(`http://127.0.0.1:${PORT}/jarvis`, { method: 'POST', body, headers })
const call = async (op: string, input = {}, with_ = key): Promise<any> => { const r = await post(seal(with_, 'phone', { id: crypto.randomUUID(), at: Date.now(), op, input })); return r.status === 200 ? unseal(with_, 'pc', await r.text()) : r.status }
beforeAll(async () => { expect((await phone.start()).error).toBeNull(); key = keyBytes(readPairing(phone.code()!.value).key) })
afterAll(() => phone.stop())

test('the code pairs a phone, and changes go straight into the lists', async () => {
  data.addMemory('Likes tea')
  const at = Date.now()
  const answer = await call('sync', { ops: [{ list: 'todos', id: 't1', item: { id: 't1', text: 'Milk', done: false, createdAt: at } }] })
  expect(answer.result).toMatchObject({ waiting: 0, jarvis: { running: true, version: '9' } })
  expect(answer.result.hosts[0]).toMatch(/\.local$/)
  expect(answer.result.lists.memories[0].text).toBe('Likes tea')
  expect(data.todos.get().map((t) => t.text)).toEqual(['Milk'])
  expect(ran).toContain('connected')
  expect((await call('sync', { ops: [{ list: 'todos', id: 't2', item: { id: 't2', text: 5 } }] })).ok).toBe(false)
  expect(data.todos.get()).toHaveLength(1)
})
test('routines are shared too, and a new schedule does not start at once', async () => {
  const item = { id: 'r1', name: 'Bedtime', say: ['good night'], steps: ['Brief me'], schedule: { time: '00:00', repeat: 'daily' }, lastRun: 5 }
  const { result } = await call('sync', { ops: [{ list: 'workflows', id: 'r1', item }] })
  expect(result.lists.workflows.at(-1)).toMatchObject({ name: 'Bedtime', say: ['good night'] })
  expect(data.workflows.get().at(-1)!.lastRun).toBeGreaterThan(Date.now() - 5000)
  expect((await call('sync', { ops: [{ list: 'workflows', id: 'r2', item: { id: 'r2', name: 'X', steps: [] } }] })).ok).toBe(false)
})
test('the phone sees the screen live, only while it is allowed and open', async () => {
  const live = (input: object) => call('tool', { name: 'live_screen', input })
  expect(await live({ action: 'next' })).toMatchObject({ ok: false, error: 'The live screen was stopped on the computer.' })
  expect((await live({ action: 'open' })).result.result).toEqual({ seq: 7, jpeg: btoa('film'), mouse: { x: 0.5, y: 0.25 } })
  expect((await live({ action: 'next', after: 7 })).result.result).toEqual({ mouse: { x: 0.5, y: 0.25 } })
  mediaOn = false; expect((await live({ action: 'open' })).ok).toBe(false); mediaOn = true
  expect((await live({ action: 'film' })).ok).toBe(false)
  await live({ action: 'close' }); expect((await live({ action: 'next' })).ok).toBe(false)
  screenOn = true
  expect((await call('tool', { name: 'see_screen', input: { live: true } })).result.result).toEqual({ jpeg: btoa('picture'), earlier: [btoa('before')] })
  screenOn = false
})
test('the live screen comes as one stream, and only a few pictures are on their way', async () => {
  const id = crypto.randomUUID(), stop = new AbortController()
  const open = (action = 'stream') => post(seal(key, 'phone', { id, at: Date.now(), op: 'tool', input: { name: 'live_screen', input: { action } } }))
  mediaOn = false; const refused = await open(); expect(refused.headers.get('content-type')).toBe('text/plain'); expect(unseal(key, 'pc', await refused.text())).toMatchObject({ ok: false }); mediaOn = true
  flood = true
  const id2 = crypto.randomUUID()
  const r = await fetch(`http://127.0.0.1:${PORT}/jarvis`, { method: 'POST', signal: stop.signal, body: seal(key, 'phone', { id: id2, at: Date.now(), op: 'tool', input: { name: 'live_screen', input: { action: 'stream' } } }) })
  expect(r.headers.get('content-type')).toBe('application/octet-stream')
  const reader = r.body!.getReader(); let held = Buffer.alloc(0); const got: number[] = []
  const pump = (async () => { for (;;) { const { done, value } = await reader.read(); if (done) return; held = Buffer.concat([held, value]); while (held.length > 4 && held.length >= 4 + held.readUInt32BE()) { const n = held.readUInt32BE(), p = Buffer.from(unsealBytes(key, id2, held.subarray(4, 4 + n))); held = held.subarray(4 + n); if (p[0] === 1) { expect(p.subarray(9).toString()).toBe('film'); expect(p.readUInt16BE(5)).toBe(32768); got.push(p.readUInt32BE(1)) } } } })().catch(() => {})
  await new Promise((d) => setTimeout(d, 200)); expect(got).toHaveLength(3)
  await call('tool', { name: 'live_screen', input: { action: 'arrived', after: got[1] } }); await new Promise((d) => setTimeout(d, 100)); expect(got).toHaveLength(5)
  stop.abort(); await pump; await new Promise((d) => setTimeout(d, 100)); flood = false
  expect((await call('tool', { name: 'live_screen', input: { action: 'next' } })).ok).toBe(false)
})
test('the live screen as video', async () => {
  const watch = async (video: boolean) => {
    const id = crypto.randomUUID(), stop = new AbortController(), got: string[] = []; let last = 0
    const r = await fetch(`http://127.0.0.1:${PORT}/jarvis`, { method: 'POST', signal: stop.signal, body: seal(key, 'phone', { id, at: Date.now(), op: 'tool', input: { name: 'live_screen', input: { action: 'stream', video } } }) })
    const reader = r.body!.getReader(); let held = Buffer.alloc(0)
    const over = (async () => { for (;;) { const { done, value } = await reader.read(); if (done) return; held = Buffer.concat([held, value]); while (held.length > 4 && held.length >= 4 + held.readUInt32BE()) { const n = held.readUInt32BE(), p = Buffer.from(unsealBytes(key, id, held.subarray(4, 4 + n))); held = held.subarray(4 + n); if (p[0] !== 2) { got.push(p[0] + p.subarray(9).toString()); last = p.readUInt32BE(1) } } } })().catch(() => {})
    await new Promise((d) => setTimeout(d, 150))
    return { got, last: () => last, end: async () => { stop.abort(); await over; await new Promise((d) => setTimeout(d, 350)) } }
  }
  const arrived = async (after: number) => { await call('tool', { name: 'live_screen', input: { action: 'arrived', after } }); await new Promise((d) => setTimeout(d, 80)) }
  // A computer that cannot make video, a phone that cannot play it, and one where it fails: pictures as before.
  for (const [on, asks] of [[false, true], [true, false], ['broken', true]] as const) { videoOn = on; const v = await watch(asks); expect(v.got[0]).toBe('1film'); await v.end() }
  videoOn = true; films.length = 0; stopped = 0
  const v = await watch(true)
  expect(v.got).toEqual(['4c', '5k'])
  films[0]!('delta', Buffer.from('d')); await arrived(v.last()); expect(v.got.at(-1)).toBe('6d')
  // Nothing is confirmed for a while: pictures are left out, and afterwards a new film begins with a whole one.
  films[0]!('delta', Buffer.from('e')); await new Promise((d) => setTimeout(d, 1700)); const before = v.got.length
  films[0]!('delta', Buffer.from('f')); films[0]!('delta', Buffer.from('g')); await arrived(v.last())
  expect(v.got.slice(before)).toEqual(['4c', '5k']); expect(films).toHaveLength(2)
  // Stopped on the computer.
  filming = false; await vi.waitFor(() => expect(v.got.at(-1)).toMatch(/^3/), 5000); expect(v.got.at(-1)).toMatch(/^3.*stopped on the computer/)
  await v.end(); expect(stopped).toBeGreaterThan(0); videoOn = false
}, 20_000)
test('the phone gets speech from the JARVIS voice', async () => {
  const say = (input: object) => call('tool', { name: 'speak', input })
  expect(await say({ text: 'Hello.' })).toMatchObject({ ok: false, error: 'Not here yet.' })
  voiceOn = true
  expect((await say({})).result.result).toEqual({ ok: true })
  expect((await say({ text: 'Hello.' })).result.result.wav).toBe(btoa('Hello.'))
  expect((await say({ text: 'x'.repeat(1001) })).ok).toBe(false)
})
test('steering needs the switch on the computer', async () => {
  const go = () => call('tool', { name: 'remote', input: { events: [] } })
  expect((await go()).error).toMatch(/switched off/)
  expect(steered).toEqual([])
  remoteOn = true; expect((await go()).ok).toBe(true); expect(steered).toHaveLength(1); remoteOn = false
})
test('habits are shared, and earlier days are kept on both sides', async () => {
  const item = { id: 'h1', text: 'Read', createdAt: 1, log: { '2026-01-01': 1 } }
  await call('sync', { ops: [{ list: 'habits', id: 'h1', item }] })
  const { result } = await call('sync', { ops: [{ list: 'habits', id: 'h1', item: { ...item, log: { '2026-01-02': 1 } } }] })
  expect(result.lists.habits[0].log).toEqual({ '2026-01-01': 1, '2026-01-02': 1 })
  expect((await call('sync', { ops: [{ list: 'habits', id: 'h2', item: { ...item, id: 'h2', log: { __proto__x: 1 } } }] })).ok).toBe(false)
})
test('only listed actions run, and power needs a one-time yes', async () => {
  expect((await call('tool', { name: 'media', input: {} })).ok).toBe(true)
  expect(await call('tool', { name: 'see_screen', input: {} })).toMatchObject({ ok: false, error: 'Switched off.' })
  screenOn = true; expect((await call('tool', { name: 'see_screen', input: {} })).result.result.jpeg).toBe(btoa('picture'))
  mediaOn = false; expect((await call('tool', { name: 'see_screen', input: {} })).ok).toBe(false); mediaOn = true
  expect(ran).not.toContain('see_screen')
  mediaOn = false; expect((await call('tool', { name: 'media', input: {} })).ok).toBe(false); mediaOn = true
  const { result } = await call('tool', { name: 'power', input: {} })
  expect(ran).not.toContain('REALLY')
  expect((await call('confirm', { token: result.token })).ok).toBe(true)
  expect((await call('confirm', { token: result.token })).ok).toBe(false)
  expect(ran.filter((r) => r === 'REALLY')).toHaveLength(1)
})
test('strangers, web pages, replays and old codes are refused', async () => {
  expect(await call('ping', {}, new Uint8Array(32))).toBe(403)
  const body = seal(key, 'phone', { id: crypto.randomUUID(), at: Date.now(), op: 'ping' })
  expect((await post(body, { Origin: 'https://evil.example' })).status).toBe(404)
  expect((await post(body)).status).toBe(200)
  expect((await post(body)).status).toBe(409)
  for (const no of ['8.8.8.8', '172.32.0.1', '::1']) expect(isPrivate(no)).toBe(false)
  phone.renew(); expect(await call('ping')).toBe(403)
})
test('the state of Tailscale is understood', () => {
  const status = (BackendState: string, Peer: object | null = null) => readStatus(JSON.stringify({ BackendState, Self: { TailscaleIPs: ['fd7a:115c::1', '100.101.102.103'] }, Peer }))
  expect(status('NeedsLogin').state).toBe('signed-out')
  expect(status('Stopped').state).toBe('off')
  expect(status('Running').state).toBe('no-phone')
  expect(status('Running', { a: { OS: 'windows', Online: true } }).state).toBe('no-phone')
  expect(status('Running', { a: { OS: 'iOS', Online: false } })).toEqual({ state: 'ready', phoneOnline: false })
  expect(status('Running', { a: { OS: 'iOS', Online: true } })).toEqual({ state: 'ready', phoneOnline: true })
})
