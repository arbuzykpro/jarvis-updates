import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { Assistant } from '../src/main/assistant'
import { applyChange } from '../src/main/changes'
import { DataStore } from '../src/main/data'
import { understand } from '../src/main/instant'
import { lines, Remote, remoteKeys, remoteSchema } from '../src/main/remote'
import { ToolBox } from '../src/main/toolbox'
import { allTools } from '../src/main/tools'
import { Desk, documentPrompt, passages, type Doc } from '../src/shared/document'
import { dayKey, logged, mergeHabit, recent, saidHabit, streak, type Habit } from '../src/shared/habits'
import { interpretPrompt, interpretRequest, STOP_INTERPRETING, type Lang } from '../src/shared/languages'
import { review, ticked } from '../src/shared/review'
import { PRESETS, stylePrompt, togglePreset } from '../src/shared/style'
import { defaultSettings, type AppEvent } from '../src/shared/types'

const now = new Date(2027, 0, 6, 20, 0).getTime()
const DAY = 864e5
const habit = (text: string, ...back: number[]): Habit => ({ id: text, text, createdAt: 1, log: Object.fromEntries(back.map((b) => [dayKey(now, b), 1])) })
const ask = (text: string) => understand(text, { now: Date.now(), city: '', address: 'sir', waiting: false }) as any

describe('habits', () => {
  it('counts days in a row, and today does not break them early', () => {
    expect(streak(habit('a', 0, 1, 2, 4), now)).toBe(3)
    expect(streak(habit('a', 1, 2), now)).toBe(2)
    expect(streak(habit('a', 2, 3), now)).toBe(0)
    expect(recent(habit('a', 0, 13, 14), now).map((d) => d.count)).toEqual([1, ...Array(12).fill(0), 1])
  })
  it('survives the clock change', () => {
    const spring = new Date(2027, 2, 29, 0, 30).getTime()
    expect([0, 1, 2].map((b) => dayKey(spring, b))).toEqual(['2027-03-29', '2027-03-28', '2027-03-27'])
  })
  it('undo never goes below nothing', () => { const h = logged(logged(habit('a'), 1, now), -1, now); expect(h.log).toEqual({}); expect(logged(h, -1, now).log).toEqual({}) })
  it('hears that one was done, and ignores everything else', () => {
    const all = [habit('Drink water'), habit('Train'), habit('Read a book')]
    for (const [said, name] of [['I drank water', 'Drink water'], ["I've just had a glass of water", null], ['Jarvis, I drank two glasses of water', 'Drink water'], ['I trained today', 'Train'], ['I went to the gym', 'Train'], ['I read a book', 'Read a book'], ['I want to drink water', null], ["I didn't drink water", null], ['Did I drink water?', null], ['I read an article about a war', null], ['I like water', null]] as const) expect(saidHabit(said, all)?.habit.text ?? null, said).toBe(name)
    expect(saidHabit('Yesterday I trained', all)?.back).toBe(1)
  })
  it('keeps both devices\' earlier days, and follows the newer one for today', () => {
    expect(mergeHabit(habit('a', 0, 1, 3), habit('a', 2), now).log).toEqual(habit('a', 1, 2, 3).log)
  })
})

describe('evening review', () => {
  it('looks back and ahead with real data', () => {
    const todos = [{ text: 'Essay', done: true, doneAt: now - 1e6 }, { text: 'Old one', done: true, doneAt: now - 2 * DAY }, { text: 'Laundry', done: false, dueAt: now - DAY }]
    const said = review({ now, address: 'sir', todos, reminders: [{ text: 'Dentist', kind: 'reminder', dueAt: new Date(2027, 0, 7, 9).getTime() }], habits: [habit('Read', 0), habit('Train', 1, 2, 3)], events: [{ title: 'Physics test', start: new Date(2027, 0, 7, 11).getTime(), allDay: false }] })
    expect(said).toMatch(/You finished 1 task: Essay\./)
    expect(said).not.toMatch(/Old one/)
    expect(said).toMatch(/Laundry/)
    expect(said).toMatch(/Habits kept today: Read\. Still to do: Train\. Train would end a streak of 3 days\./)
    expect(said).toMatch(/Tomorrow: Dentist at 0?9:00 and Physics test at 11:00\./)
  })
  it('ticking keeps the time, and unticking forgets it', () => { const t = ticked({ text: 'a', done: false }, true, 5); expect(t).toEqual({ text: 'a', done: true, doneAt: 5 }); expect(ticked(t, false)).toEqual({ text: 'a', done: false }) })
  it('is understood', () => { for (const t of ['Evening review', 'Review my day', 'How was my day?', 'Give me my evening review']) expect(ask(t), t).toEqual({ special: 'review' }) })
})

describe('personality and presets', () => {
  it('opposites replace each other, others add up', () => {
    const on = togglePreset(togglePreset([], 'short'), 'simple')
    expect(on).toEqual(expect.arrayContaining(['short', 'simple']))
    expect(togglePreset(on, 'detailed')).not.toContain('short')
    expect(togglePreset(on, 'short')).toEqual(['simple'])
    expect(togglePreset(on, 'formal')).toEqual(['simple', 'formal'])
  })
  it('reaches the AI', () => { const all = stylePrompt('coach', ['short']).join('\n'); expect(all).toContain(PRESETS[0].prompt); expect(all).not.toBe(stylePrompt('dry', ['short']).join('\n')) })
})

describe('interpreter', () => {
  it('knows when it is wanted', () => {
    expect(interpretRequest('Interpret between English and Polish')).toEqual({ pair: ['en', 'pl'] })
    expect(interpretRequest('start the interpreter')).toEqual({ pair: null })
    for (const t of ['interpret my dream', 'translate hello into Polish', 'interpret between English and English']) expect(interpretRequest(t), t).toBeNull()
    for (const t of ['stop interpreting', 'Stop.', 'Jarvis, stop the interpreter please']) expect(STOP_INTERPRETING.test(t), t).toBe(true)
    for (const t of ['Where does the bus stop?', 'Please stop here at the corner']) expect(STOP_INTERPRETING.test(t), t).toBe(false)
    expect(interpretPrompt('Hola', ['en', 'es'], 'es')).toMatch(/from Spanish into English/)
  })
})

describe('documents', () => {
  const doc: Doc = { name: 'Contract.pdf', pages: Array.from({ length: 60 }, (_, i) => `${'Ordinary text about nothing much. '.repeat(60)}${i === 41 ? 'The cancellation period is three months.' : ''}`), images: [] }
  it('finds the passage in a long one', () => {
    const { text, whole } = passages(doc, 'How long is the cancellation period?', 8000)
    expect(whole).toBe(false); expect(text.length).toBeLessThanOrEqual(8000)
    expect(text).toContain('three months'); expect(text).toContain('[Page 42]')
    expect(passages(doc, 'Summarise it', 8000).text).toContain('[Page 1]')
    expect(documentPrompt(doc, 'x', 8000)).toContain('Contract.pdf')
  })
  it('only the first thing said belongs to it', () => { const d = new Desk(); expect(d.take()).toBeNull(); d.open(doc); expect(d.take()).toBe(doc); expect(d.take()).toBeNull(); d.expect(); expect(d.take()).toBe(doc); d.close(); d.expect(); expect(d.take()).toBeNull() })
})

describe('in a conversation', () => {
  const setup = () => {
    const data = new DataStore(mkdtempSync(join(tmpdir(), 'jc-'))), events: AppEvent[] = [], desk = new Desk()
    let pair: [Lang, Lang] | null = null
    const host = { focus: () => '', copy: () => {}, see: async () => 'x', map: () => {}, scale: () => {}, document: async () => ({ answer: 'x' }) }
    const assistant = new Assistant({ data, tools: new ToolBox(allTools, { data, openExternal: async () => {}, host }), keys: { get: () => 'KEY', has: () => true }, settings: () => defaultSettings, personality: () => '', emit: (e) => events.push(e), line: async (w) => `line ${w}`, map: () => '',
      paper: { name: () => desk.doc?.name ?? null, take: () => desk.take() && (async (q) => `About ${q}`) },
      interpreter: { pair: () => pair, start: (p) => { pair = p ?? ['en', 'de']; return 'Interpreting.' }, stop: () => { pair = null; return 'Off.' }, translate: async (t) => `<${t}>` } })
    const say = async (t: string) => { events.length = 0; await assistant.text(t); return events.flatMap((e) => (e.type === 'sentence' ? [e.text] : [])).join(' ') }
    return { data, desk, say }
  }
  it('tracks and logs a habit without the AI', async () => {
    const { data, say } = setup()
    expect(await say('Track a habit called drink water')).toMatch(/keep track/)
    expect(await say('I drank water')).toBe('Noted: Drink water. A good start.')
    expect(await say('I drank water')).toMatch(/2 times today/)
    expect(streak(data.habits.get()[0]!, Date.now())).toBe(1)
    expect(await say('How are my habits?')).toMatch(/Drink water: done today, 1 day in a row/)
    expect(await say('Evening review')).toBe('line review')
  })
  it('translates everything until it is told to stop, and runs no command meanwhile', async () => {
    const { data, say } = setup()
    await say('Interpret between English and Spanish')
    expect(await say('Add milk to my tasks')).toBe('<Add milk to my tasks>')
    expect(data.todos.get()).toEqual([])
    expect(await say('Stop interpreting')).toBe('Off.')
    expect(await say('Add milk to my tasks')).toMatch(/Added/)
  })
  it('a question right after opening a document goes to it, a command does not', async () => {
    const { desk, say } = setup()
    desk.open({ name: 'a.pdf', pages: ['x'], images: [] })
    expect(await say('What does it say about rent')).toBe('About What does it say about rent')
  })
  it('the lists accept changes from the window', async () => {
    const { data } = setup(); const agents = { start: () => null, stop: () => {} } as any
    applyChange({ do: 'habit.add', text: 'Read' }, data, agents, () => {})
    const { id } = data.habits.get()[0]!
    applyChange({ do: 'habit.log', id, by: 1 }, data, agents, () => {}); expect(streak(data.habits.get()[0]!, Date.now())).toBe(1)
    applyChange({ do: 'habit.delete', id }, data, agents, () => {}); expect(data.habits.get()).toEqual([])
  })
})

describe('the iPhone as a remote', () => {
  it('takes only mouse and key events', () => {
    expect(remoteKeys('alt+tab')).toEqual([18, 9]); expect(remoteKeys('shift+f5')).toEqual([16, 116]); expect(remoteKeys('win')).toEqual([91])
    for (const k of ['', 'a+b', 'ctrl+rm', 'ctrl+alt+shift+win+a', 'constructor', 'toString']) expect(remoteKeys(k), k).toBeNull()
    for (const e of [{ do: 'run', text: 'x' }, { do: 'move', x: 1.5, y: 0 }, { do: 'move', x: 1e6, y: 0 }, { do: 'type', text: 'x'.repeat(501) }]) expect(remoteSchema.safeParse({ events: [e] }).success).toBe(false)
    expect(lines({ do: 'type', text: 'a b\nm 1 1\u0007' })).toEqual([`t ${Buffer.from('a b\nm 1 1').toString('base64')}`])
    expect(lines({ do: 'click', button: 'right' })).toEqual(['b 8', 'b 16'])
  })
  const fake = () => { const p: any = new EventEmitter(); p.stdin = new PassThrough(); p.stdout = new PassThrough(); p.kill = vi.fn(); let got = ''; p.stdin.on('data', (d: Buffer) => { got += d }); p.got = () => got; return p }
  it('starts one helper, says so once, and lets a held button go', async () => {
    const p = fake(), open = vi.fn(() => p), started = vi.fn()
    const r = new Remote(started, open)
    const first = r.handle({ events: [{ do: 'move', x: 3, y: -4 }] })
    p.stdout.write('ready\n'); await first
    await r.handle({ events: [{ do: 'hold', on: true }] })
    expect([open.mock.calls.length, started.mock.calls.length]).toEqual([1, 1])
    await r.handle({ events: [], end: true })
    await new Promise((d) => setTimeout(d, 20))
    expect(p.got()).toBe('m 3 -4\nb 2\nb 4\n')
  })
  it('starts again after the helper has gone', async () => {
    const all = [fake(), fake()]; let n = 0
    const r = new Remote(() => {}, () => all[n++]!)
    const a = r.handle({ events: [] }); all[0]!.emit('exit'); await expect(a).rejects.toThrow('ended')
    const b = r.handle({ events: [] }); all[1]!.stdout.write('ready\n'); await b; r.stop()
  })
})
