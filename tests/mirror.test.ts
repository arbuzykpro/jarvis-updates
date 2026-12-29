import { randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { DataStore } from '../src/main/data'
import { understand } from '../src/main/instant'
import { Mirror, mirrorKey, Sealer } from '../src/main/mirror'
import { Phone } from '../src/main/phone'
import { PostBox } from '../src/main/post'
import { webLink } from '../src/shared/mirror'
import { keyBytes, readPairing } from '../src/shared/seal'
import { defaultSettings } from '../src/shared/types'

const PORT = 47861
const parts: string[] = [], live: boolean[] = []
const mirror = new Mirror({ part: (p) => parts.push(`${p.kind}${p.seq}:${p.turn}:${Buffer.from(p.data)}`), live: (on) => live.push(on) })
const post = new PostBox(() => mirror.news())
let saved: string | null = null
const data = new DataStore(mkdtempSync(join(tmpdir(), 'jm-')))
const phone = new Phone({ data, tools: [], context: {} as never, enabled: () => true, settings: () => defaultSettings, version: '9', port: PORT, mirror, post, screen: async () => Buffer.alloc(0), changed: () => {}, connected: () => {}, secret: { load: () => saved, save: (k) => { saved = k } } })
let key: Uint8Array
beforeAll(async () => { expect((await phone.start()).error).toBeNull(); key = keyBytes(readPairing(phone.code()!.value).key) })
afterAll(() => phone.stop())
const wait = (ms = 60) => new Promise((d) => setTimeout(d, ms))

/** Speaks like the part of the iPhone app that films. */
async function guest(secret = key, extra = '') {
  const wire = net.connect(PORT, '127.0.0.1'), theirs = randomBytes(32), got: string[] = []
  let held = Buffer.alloc(0), mouth!: Sealer, ears: Sealer | null = null, closed = false
  wire.on('error', () => {}); wire.on('close', () => { closed = true })
  await new Promise<void>((ready) => {
    wire.on('close', () => ready())
    wire.on('data', (d: Buffer) => {
      held = Buffer.concat([held, d])
      if (!ears) {
        const at = held.indexOf('\r\n\r\n')
        if (at < 0 || held.length < at + 36) return
        expect(held.toString('latin1', 0, 12)).toBe('HTTP/1.1 101')
        const k = mirrorKey(secret, held.subarray(at + 4, at + 36), theirs)
        held = held.subarray(at + 36); mouth = new Sealer(k, 1); ears = new Sealer(k, 2); wire.write(theirs); ready()
      }
      while (held.length >= 4 && held.length >= 4 + held.readUInt32BE()) { const n = held.readUInt32BE(), p = Buffer.from(ears.open(held.subarray(4, 4 + n))); held = held.subarray(4 + n); got.push([...p].join()) }
    })
    wire.write(`GET /mirror HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: jarvis-mirror\r\n${extra}\r\n`)
  })
  const record = (type: number, seq: number, turn: number, text: string) => { const b = Buffer.alloc(6); b[0] = type; b.writeUInt32BE(seq, 1); b[5] = turn; return mouth.close(Buffer.concat([b, Buffer.from(text)])) }
  return { wire, got, record, hello: () => wire.write(mouth.close(Buffer.from([1]))), send: (t: number, n: number, turn: number, text: string) => wire.write(record(t, n, turn, text)), closed: () => closed }
}

test('the film arrives, is confirmed, and can be ended from here', async () => {
  const a = await guest(); a.hello(); await wait(); expect(live).toEqual([true]); expect(a.got[0]).toBe('1')
  a.send(4, 0, 1, 'c'); a.send(5, 1, 6, 'whole'); a.send(6, 2, 6, 'x'.repeat(200_000)); await wait(150)
  expect(parts.map((p) => p.slice(0, 14))).toEqual(['config0:1:c', 'key1:6:whole', 'delta2:6:xxxxx']); expect(a.got.slice(1)).toEqual(['6,0,0,0,1', '6,0,0,0,2'])
  mirror.again(); await wait(); expect(parts.at(-1)).toBe('config0:1:c'); expect(a.got.at(-1)).toBe('2')
  post.add('text', 'hi'); await wait(); expect(a.got.at(-1)).toBe('5')
  // A second start takes the place of the first.
  const b = await guest(); b.hello(); await wait(); expect(a.closed()).toBe(true); expect(mirror.on).toBe(true)
  mirror.stop(); await wait(); expect(b.got.at(-1)).toBe('3'); b.wire.destroy(); await wait(); expect(mirror.on).toBe(false); expect(live.at(-1)).toBe(false)
})
test('strangers, web pages, repeated and changed pieces are refused', async () => {
  const before = live.length
  const stranger = await guest(new Uint8Array(32)); stranger.hello(); await wait(); expect(stranger.closed()).toBe(true)
  const page = await guest(key, 'Origin: https://evil.example\r\n'); await wait(); expect(page.closed()).toBe(true)
  const large = await guest(); large.wire.write(Buffer.from([0, 60, 0, 0])); await wait(); expect(large.closed()).toBe(true)
  expect(live).toHaveLength(before)
  const again = await guest(); again.hello(); await wait(); const piece = again.record(5, 1, 1, 'one'); const n = parts.length
  again.wire.write(piece); await wait(); expect(parts).toHaveLength(n + 1); again.wire.write(piece); await wait(); expect(parts).toHaveLength(n + 1); expect(again.closed()).toBe(true)
  const last = await guest(); last.hello(); await wait(); post.add('text', 'x'); phone.renew(); await wait(); expect(last.closed()).toBe(true); expect(post.list()).toEqual([])
})
test('what waits for the iPhone', () => {
  const box = new PostBox()
  box.add('text', ' milk '); box.add('link', 'www.example.com/a'); box.add('show', ''); box.add('show', '')
  expect(box.list().map((p) => [p.kind, p.text])).toEqual([['text', 'milk'], ['link', 'https://www.example.com/a'], ['show', '']])
  box.done([box.list()[0]!.id]); expect(box.list()).toHaveLength(2)
  expect(box.list(Date.now() + 6 * 60_000)).toHaveLength(1); expect(box.list(Date.now() + 90_000_000)).toHaveLength(0)
  expect(() => box.add('text', '  ')).toThrow(); expect(() => box.add('link', 'javascript:alert(1)')).toThrow()
  for (const bad of ['file:///c:/x', 'tel:112', 'hello', 'https://a b.com', 'https://me:pw@example.com', 'https://nodot']) expect(webLink(bad)).toBeNull()
})
test('he understands it without an AI', () => {
  const s = { now: Date.now(), address: 'sir', city: '', focusMinutes: 25, pending: false } as never
  expect(understand('show me my iPhone', s)).toMatchObject({ tool: 'iphone', input: { action: 'show' } })
  expect(understand("show my phone's screen", s)).toBeNull()
  expect(understand("show my iPhone's screen on my PC", s)).toMatchObject({ tool: 'iphone', input: { action: 'show' } })
  expect(understand('tell my iPhone to set a timer for 5 minutes', s)).toMatchObject({ tool: 'iphone', input: { action: 'ask', text: 'set a timer for 5 minutes' } })
  expect(understand('hide my iPhone', s)).toMatchObject({ input: { action: 'hide' } })
})
