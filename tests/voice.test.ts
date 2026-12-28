import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { phonemize } from 'phonemizer'
import { OWN_VOICES, speaksEnglish, type OwnVoiceStatus } from '../src/shared/ownvoice'
import { SentenceSplitter } from '../src/main/sentences'
import { OwnVoice, VOICE_FILES, type Helper } from '../src/main/voice'
import { portions, pronounce, written } from '../src/main/voice/pronounce'
import type { VoiceJob, VoiceReply } from '../src/main/voice/worker'

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const bytes = (n: number, fill: number) => new Uint8Array(n).fill(fill)
const parts = [bytes(5000, 1), bytes(300, 2)]
const files = parts.map((p, i) => ({ name: `f${i}.bin`, from: `x/${i}`, size: p.length, sha256: sha(p) }))
const live = () => new AbortController().signal

class Fake implements Helper {
  static all: Fake[] = []
  jobs: VoiceJob[] = []
  killed = false
  private hear: ((r: VoiceReply) => void)[] = []
  private gone: (() => void)[] = []
  constructor() { Fake.all.push(this) }
  postMessage(job: VoiceJob) { this.jobs.push(job) }
  on(event: 'message' | 'exit', listener: never) { (event === 'message' ? this.hear : this.gone as unknown[]).push(listener); return this }
  kill() { this.killed = true }
  say(r: VoiceReply) { this.hear.forEach((l) => l(r)) }
  die() { this.gone.forEach((l) => l()) }
}
function make(fetcher?: typeof fetch, have = true, restMs?: number) {
  Fake.all = []
  const dir = mkdtempSync(join(tmpdir(), 'voice-'))
  if (have) files.forEach((f, i) => writeFileSync(join(dir, f.name), parts[i]!))
  const seen: OwnVoiceStatus[] = []
  return { dir, seen, own: new OwnVoice({ dir, files, start: () => new Fake(), changed: (s) => seen.push(s), ...(fetcher ? { fetcher } : {}), ...(restMs ? { restMs } : {}) }) }
}
const answer = (change?: (b: Uint8Array) => Uint8Array) => (async (url: string) => { const b = parts[Number(url.at(-1))]!; return new Response((change?.(b) ?? b) as BodyInit) }) as unknown as typeof fetch

describe('the JARVIS voice', () => {
  it('downloads once, with progress, and only from the pinned place', async () => {
    const { own, seen, dir } = make(answer(), false)
    expect(own.status().state).toBe('missing')
    await Promise.all([own.download(), own.download()])
    expect(own.status()).toEqual({ state: 'ready', percent: 100, error: null })
    expect(seen[0]).toMatchObject({ state: 'loading', percent: 0 }); expect(seen.at(-1)?.state).toBe('ready')
    expect(readdirSync(dir).toSorted()).toEqual(['f0.bin', 'f1.bin'])
    expect(VOICE_FILES.every((f) => /^[0-9a-f]{64}$/.test(f.sha256))).toBe(true)
  })
  it.each([['changed', (b: Uint8Array) => b.map(() => 9)], ['longer', (b: Uint8Array) => bytes(b.length + 1, 1)], ['shorter', (b: Uint8Array) => b.slice(1)]])('refuses a file that is %s', async (_n, change) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { own, dir } = make(answer(change), false)
    await own.download()
    expect(own.status()).toMatchObject({ state: 'missing', error: 'The download arrived damaged. Please try again.' })
    expect(readdirSync(dir)).toEqual([])
  })
  it('says when the internet is missing, and can try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let on = false
    const { own } = make((async (u: string) => { if (!on) throw new Error('no net'); return answer()(u) }) as unknown as typeof fetch, false)
    await own.download(); expect(own.status().error).toMatch(/did not work/)
    on = true; await own.download(); expect(own.status()).toMatchObject({ state: 'ready', error: null })
  })
  it('makes one sentence after the other, and drops what is no longer needed', async () => {
    const { own } = make()
    const stop = new AbortController()
    const one = own.speak('One.', 'gentleman', live()), two = own.speak('Two.', 'lewis', stop.signal), three = own.speak('Three.', 'lewis', live())
    const f = Fake.all[0]!
    expect(f.jobs).toHaveLength(0)
    f.say({ ready: true }); expect(f.jobs.map((j) => j.text)).toEqual(['One.']); expect(f.jobs[0]!.mix).toEqual(OWN_VOICES.gentleman.mix)
    stop.abort(); await expect(two).rejects.toBeDefined()
    f.say({ id: f.jobs[0]!.id, wav: bytes(3, 1) }); await expect(one).resolves.toHaveLength(3)
    expect(f.jobs.map((j) => j.text)).toEqual(['One.', 'Three.'])
    f.say({ id: f.jobs[1]!.id, wav: bytes(4, 1) }); await expect(three).resolves.toHaveLength(4)
    own.stop()
  })
  it('recovers when the process ends', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { own } = make()
    const lost = own.speak('One.', 'george', live()); Fake.all[0]!.say({ ready: true }); Fake.all[0]!.die()
    await expect(lost).rejects.toMatchObject({ kind: 'server' })
    void own.speak('Two.', 'george', live()).catch(() => {}); expect(Fake.all).toHaveLength(2); own.stop()
  })
  it('leaves the memory after a while', async () => {
    const { own } = make(undefined, true, 20)
    own.warm(); expect(Fake.all).toHaveLength(1); await new Promise((r) => setTimeout(r, 60)); expect(Fake.all[0]!.killed).toBe(true)
  })
  it('mixes add up, and the files exist only after the download', () => {
    for (const v of Object.values(OWN_VOICES)) expect(Object.values(v.mix).reduce((a, b) => a + b, 0)).toBeCloseTo(1)
    expect(existsSync(join(make(undefined, false).dir, 'f0.bin'))).toBe(false)
  })
  it('only speaks English', () => {
    expect(speaksEnglish('It is 5° in Kyiv.', 'en')).toBe(true); expect(speaksEnglish('Добрий вечір.', 'en')).toBe(false); expect(speaksEnglish('Guten Abend.', 'de')).toBe(false)
  })
})

describe('the first piece', () => {
  const split = (text: string) => new SentenceSplitter(true).push(`${text}\n`).filter(Boolean)
  it('is short when the sentence is long, and only once', () => {
    expect(split('You have two reminders today, and the rest of the evening is free, as far as I know. Shall I read them, or do you prefer the list?')).toEqual(['You have two reminders today,', 'and the rest of the evening is free, as far as I know.', 'Shall I read them, or do you prefer the list?'])
  })
  it('stays whole when a piece would be tiny', () => {
    expect(split('Good evening, sir, it is a quiet day.')).toEqual(['Good evening, sir, it is a quiet day.']); expect(split('This is how I sound, sir.')).toEqual(['This is how I sound, sir.'])
  })
})

describe('how he reads', () => {
  it.each([
    ['It is 13:49.', 'It is 13 49.'], ['At 7:00 and 8:05', "At 7 o'clock and 8 oh 5"], ['In 1648', 'In 16 48'], ['In 2026', 'In 20 26'], ['In 2005', 'In 2005'],
    ['1,250 files', '1250 files'], ['$1,250 or 2,048', '1250 dollars or 2048'], ['3.5 GB', '3 point 5 GB'], ['-3°C today', 'minus 3 degrees today'], ['It is 56% full', 'It is 56 percent full'], ['$5.50 or €1', '5 dollars and 50 cents or 1 euro'], ['Mr. Stark', 'Mister Stark'], ['10-12 pages', '10 to 12 pages'], ['8 a.m. sharp', '8 a m sharp'], ['JARVIS is here', 'Jarvis is here']
  ])('%s', (text, spoken) => expect(written(text)).toBe(spoken))
  it('turns text into sounds and keeps the punctuation', async () => {
    const s = await pronounce('Good evening, sir. Shall I remind you?', (p) => phonemize(p, 'en'))
    expect(s).toMatch(/^ɡˈʊd ˈiːvnɪŋ, sˈɜː\. .+\?$/)
  })
  it('cuts long text into portions the model can take', () => {
    const long = Array.from({ length: 60 }, (_, i) => `sounds number ${i},`).join(' ')
    const p = portions(long); expect(p.every((x) => x.length <= 400)).toBe(true); expect(p.join(' ')).toBe(long); expect(portions('a'.repeat(900))).toHaveLength(3); expect(portions('')).toEqual([])
  })
})
