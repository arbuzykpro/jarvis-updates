import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { phonemize } from 'phonemizer'
import { OWN_VOICES, voiceFor, type OwnVoiceStatus } from '../src/shared/ownvoice'
import { SentenceSplitter } from '../src/main/sentences'
import { letters, pieces, writtenUkrainian } from '../src/main/voice/ukrainian'
import { OwnVoice, UKRAINIAN_FILES, VOICE_FILES, type Helper } from '../src/main/voice'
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
    expect([...VOICE_FILES, ...UKRAINIAN_FILES].every((f) => /^[0-9a-f]{64}$/.test(f.sha256))).toBe(true)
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
  it('knows which voice fits a text', () => {
    expect(voiceFor('It is 5° in Kyiv.', 'en')).toBe('en'); expect(voiceFor('Добрий вечір.', 'en')).toBe('uk'); expect(voiceFor('Відкриваю Spotify.', 'uk')).toBe('uk'); expect(voiceFor('Good evening.', 'uk')).toBe('en')
    expect(voiceFor('Guten Abend.', 'de')).toBeNull(); expect(voiceFor('Добрый вечер, это я.', 'uk')).toBeNull(); expect(voiceFor('42', 'uk')).toBe('uk'); expect(voiceFor('42', 'es')).toBeNull()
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

describe('how he reads Ukrainian', () => {
  it.each([
    ['Зараз 18:30.', 'зараз вісімнадцята тридцять.'], ['О 9:05', "о дев'ята нуль п'ять"], ['Опівдні 12:00', 'опівдні дванадцята нуль нуль'], ['У вас 2 справи й 1 нагадування.', 'у вас дві справи й одне нагадування.'], ['Ще 21 хвилина', 'ще двадцять одна хвилина'], ['Надворі -3°C.', 'надворі мінус три градуси.'],
    ['Заряд 81%, диск 45%', "заряд вісімдесят один відсоток, диск сорок п'ять відсотків"], ['1 250 000 людей', "мільйон двісті п'ятдесят тисяч людей"], ['У 2026 році', 'у дві тисячі двадцять шість році'], ['Це 2,5 км', "це два кома п'ять кілометра"], ['Відкриваю Spotify та YouTube.', 'відкриваю спотіфай та ютуб.'],
    ['Коштує $20.', 'коштує двадцять доларів.'], ['«Привіт», — каже JARVIS…', 'привіт, — каже джарвіс.'], ['Wi-Fi 5 ГБ', "вайфай п'ять гігабайтів"], ['Код 007', 'код нуль нуль сім'], ['п’ять об’єктів 🙂', "п'ять об'єктів"], ['11 хв і 3 год', 'одинадцять хвилин і три години']
  ])('%s', (text, said) => { expect(writtenUkrainian(text)).toBe(said) })
  it('leaves nothing the model cannot say', () => { expect(writtenUkrainian('Ціна: 100 € + café №5 <b> ёлка 1/2 A&B')).toMatch(/^[а-яіїєґ' ,.:—-]+$/) })
  it('takes long texts in pieces, and turns letters into numbers', () => {
    const long = pieces('слово '.repeat(200).trim()); expect(long.length).toBeGreaterThan(3); expect(long.every((p) => p.length <= 260)).toBe(true); expect(long.join(' ')).toBe('слово '.repeat(200).trim())
    expect(pieces('так. ні! ...')).toEqual(['так.', 'ні!']); expect(letters('а я')).toEqual([1, 0, 12, 0, 3, 0, 44, 0, 2]); expect(letters('й')).toEqual([1, 0, 22, 0, 46, 0, 2])
  })
})
