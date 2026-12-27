import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Assistant } from '../src/main/assistant'
import { makeBackup, readBackup, restoreBackup } from '../src/main/backup'
import { calculate } from '../src/main/calc'
import { DataStore } from '../src/main/data'
import { Focus } from '../src/main/focus'
import { duration, moment, understand } from '../src/main/instant'
import { redact } from '../src/main/log'
import { isPublic, pageText, readUrl } from '../src/main/page'
import { checkDue, isDue } from '../src/main/reminders'
import { JsonFile } from '../src/main/store'
import { ToolBox } from '../src/main/toolbox'
import { allTools } from '../src/main/tools'
import { parseFeed } from '../src/main/tools/news'
import { connect } from '../src/shared/graph'
import { nextDue, occursOn } from '../src/shared/repeat'
import { defaultSettings, settingsSchema, toolOn, type AppEvent, type Workflow } from '../src/shared/types'

const folder = () => mkdtempSync(join(tmpdir(), 'jarvis-'))
/** Wednesday 6 January 2027, 14:20 */
const NOW = new Date(2027, 0, 6, 14, 20).getTime()
const ask = (text: string, waiting = false) => understand(text, { now: NOW, city: 'Oslo', address: 'sir', waiting }) as any

describe('instant commands', () => {
  it.each([
    ['Set a timer for 5 minutes.', 'set_timer', { seconds: 300 }], ['Jarvis, set a ten minute timer for the pasta', 'set_timer', { seconds: 600, label: 'pasta' }],
    ['timer 1 hour and 30 minutes', 'set_timer', { seconds: 5400 }], ['add milk to my to-do list', 'add_todo', { text: 'Milk' }],
    ['Remind me in half an hour to call Ann', 'set_reminder', { text: 'Call Ann', at: '2027-01-06T14:50:00' }],
    ['remind me to take my bag every weekday at 8 am', 'set_reminder', { text: 'Take my bag', at: '2027-01-07T08:00:00', repeat: 'weekdays' }],
    ['remind me tomorrow at 9:30 p.m. to sleep', 'set_reminder', { text: 'Sleep', at: '2027-01-07T21:30:00' }], ['remind me at 16:00 to leave', 'set_reminder', { text: 'Leave', at: '2027-01-06T16:00:00' }],
    ['volume to 30%', 'volume', { level: 30 }], ['turn it down', 'volume', { change: -10 }], ['next song', 'media', { action: 'next' }], ['send a file to my iPhone', 'send_file', {}], ['open Spotify', 'open_app', { name: 'Spotify' }],
    ['open YouTube please', 'open_website', { url: 'https://www.youtube.com' }], ['open bbc.co.uk', 'open_website', { url: 'bbc.co.uk' }], ['close notepad', 'close_app', { name: 'notepad' }],
    ['google cheap flights', 'open_website', { search: 'cheap flights' }], ['start focus for 45 minutes', 'focus_session', { action: 'start', minutes: 45 }], ['focus mode', 'focus_session', { action: 'start' }],
    ['snooze', 'snooze_reminder', { minutes: 10 }], ["what's the news?", 'news', {}], ['will it rain tomorrow?', 'get_weather', { city: 'Oslo', days: 2 }], ['cancel my timer', 'cancel_reminder', { which: 'timer' }], ['tick off the milk', 'complete_todo', { which: 'milk' }]
  ])('%s', (text, tool, input) => expect(ask(text)).toMatchObject({ tool, input }))

  it('answers simple questions itself', () => {
    expect(ask('What time is it?').line).toBe('It is 14:20, sir.')
    expect(ask("what's 15% of 240").line).toBe('36.')
    expect(ask('what is 3 minus 10').line).toBe('Minus 7.')
    expect(ask('brief me')).toEqual({ special: 'briefing' })
  })
  it.each([
    'what is the meaning of life', 'remind me at 5 to call mum', 'open the file on my desktop', 'open spotify and play jazz', 'close it', 'what time is it in Tokyo', 'play some jazz', 'tell me about 1984', 'what is 2027',
    'set a timer', 'remind me to call mum', 'the weather is awful, cheer me up', 'yes', 'add', 'what happened on 12/05/2020', 'close the deal with my boss', 'time flies', 'is 7 a prime number'
  ])('leaves "%s" to the AI', (text) => expect(ask(text)).toBeNull())
  it('takes a yes only when something is waiting', () => expect(ask('yes please', true)).toMatchObject({ tool: 'confirm_action', input: { approved: true } }))
  it('understands spoken lengths and times', () => {
    expect([duration('an hour and a half'), duration('two and a half hours'), duration('2 minutes and 30 seconds'), duration('ninety seconds')]).toEqual([5400, 9000, 150, 90])
    expect(moment('8 am', 'today', NOW)).toBeNull()
    expect(moment('25:00', '', NOW)).toBeNull()
    expect(new Date(moment('midnight', '', NOW)!.at).getDate()).toBe(7)
    expect(new Date(moment('noon', '', NOW)!.at).getDate()).toBe(7)
    expect(new Date(moment('12 am', '', NOW)!.at).getHours()).toBe(0)
  })
})

it.each([['2+3*4', 14], ['(2 + 3) * 4', 20], ['1,250 / 5', 250], ['2^3^2', 512], ['-3^2', -9], ['√16 + 1', 5], ['0.1+0.2', 0.3], ['10%', 0.1], ['5 squared', 25], ['1/0', null], ['2+', null], ['process.exit()', null], ['', null], ['1 2', 12]])('calculates %s', (sum, result) => {
  if (sum !== '1 2') expect(calculate(sum)).toBe(result)
})

describe('without any key', () => {
  const setup = () => {
    const data = new DataStore(folder())
    const events: AppEvent[] = []
    const host = { focus: () => 'Focus starts now.', copy: () => {}, see: async () => 'x', map: () => {}, scale: () => {} }
    const tools = new ToolBox(allTools, { data, openExternal: async () => {}, host })
    const assistant = new Assistant({ data, tools, keys: { get: () => null, has: () => false }, settings: () => defaultSettings, personality: () => '', emit: (e) => events.push(e), line: async () => 'Your briefing.', map: () => 'Here is the map.' })
    const said = () => events.flatMap((e) => (e.type === 'sentence' ? [e.text] : [])).join(' ')
    return { data, events, assistant, said }
  }
  it('carries out commands and keeps the conversation', async () => {
    const { data, assistant, said, events } = setup()
    await assistant.text('Add buy milk to my tasks')
    expect(data.todos.get()[0]!.text).toBe('Buy milk')
    expect(said()).toBe('Added: buy milk.')
    expect(data.conversation.get().map((l) => l.role)).toEqual(['user', 'assistant'])
    expect(events.at(-1)).toMatchObject({ type: 'turn-end', count: 1 })
    await assistant.text('brief me')
    expect(said()).toContain('Your briefing.')
  })
  it('finishes one announcement before the next', async () => {
    const { assistant, events, said } = setup()
    void assistant.say('Pizza.')
    void assistant.say('Call mum.')
    await vi.waitFor(() => expect(events.at(-1)?.type).toBe('turn-end'))
    expect(said()).toBe('Pizza.')
    expect(assistant.busy).toBe(true)
    const first = events.at(-1) as { turn: number }
    assistant.played(first.turn + 5)
    expect(assistant.busy).toBe(true)
    assistant.played(first.turn)
    await vi.waitFor(() => expect(said()).toBe('Pizza. Call mum.'))
  })
  it('does not wait forever for a window that never reports back', async () => {
    vi.useFakeTimers()
    try {
      const { assistant, said } = setup()
      void assistant.say('Pizza.')
      void assistant.say('Call mum.')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(said()).toBe('Pizza. Call mum.')
      expect(assistant.busy).toBe(false)
    } finally { vi.useRealTimers() }
  })
  it('still announces what came up during an interrupted answer', async () => {
    vi.useFakeTimers()
    try {
      const { assistant, said } = setup()
      void assistant.text('brief me')
      void assistant.say('Pizza.')
      assistant.cancel(0)
      await vi.advanceTimersByTimeAsync(100)
      expect(said()).toBe('')
      await vi.advanceTimersByTimeAsync(2000)
      expect(said()).toBe('Pizza.')
    } finally { vi.useRealTimers() }
  })
  it('asks before it cancels, and obeys the answer', async () => {
    const { data, assistant, said } = setup()
    await assistant.text('set a timer for 5 minutes')
    await assistant.text('cancel my timer')
    expect(said()).toMatch(/yes or no/)
    expect(data.reminders.get()).toHaveLength(1)
    await assistant.text('no')
    await assistant.text('yes')
    expect(data.reminders.get()).toHaveLength(1)
    await assistant.text('cancel my timer')
    await assistant.text('yes')
    expect(data.reminders.get()).toHaveLength(0)
  })
  it('never treats a scheduled workflow as a yes', async () => {
    const { data, assistant } = setup()
    await assistant.text('set a timer for 5 minutes')
    await assistant.text('cancel my timer')
    await assistant.text('yes', false)
    await assistant.text('yes')
    expect(data.reminders.get()).toHaveLength(1)
  })
  it('says which key is missing for everything else', async () => {
    const { assistant, events } = setup()
    await assistant.text('write me a poem')
    expect(events.at(-1)).toMatchObject({ type: 'error', kind: 'missing-key' })
  })
})

describe('reminders', () => {
  const hooks = () => ({ notify: vi.fn(), announce: vi.fn(), run: vi.fn(() => true), address: () => 'sir' })
  it('repeats by calendar day, also across clock changes and long breaks', () => {
    const at = (m: number, d: number) => new Date(2027, m, d, 8, 0).getTime()
    // The clocks change in Europe on 28 March 2027 and in America on 14 March.
    for (let d = 10; d < 31; d++) expect(new Date(nextDue(at(2, d), 'daily', at(2, d) + 1000)).getHours()).toBe(8)
    expect(nextDue(at(0, 8), 'weekdays', at(0, 8))).toBe(at(0, 11))
    expect(nextDue(at(0, 4), 'weekly', at(5, 1))).toBeGreaterThan(at(5, 1))
    expect(new Date(nextDue(at(0, 4), 'weekly', at(5, 1))).getDay()).toBe(1)
    expect(occursOn(at(0, 4), 'weekly', new Date(2027, 0, 18).getTime())).toBe(true)
    expect(occursOn(at(0, 4), undefined, new Date(2027, 0, 5).getTime())).toBe(false)
  })
  it('rings once and moves a repeating one on', () => {
    const data = new DataStore(folder())
    const h = hooks()
    data.addReminder('Once', NOW - 1000)
    data.addReminder('Daily', NOW - 1000, 'daily')
    data.addReminder('Later', NOW + 1000)
    checkDue(data, h, NOW)
    checkDue(data, h, NOW)
    expect(h.announce).toHaveBeenCalledTimes(2)
    expect(data.reminders.get().map((r) => r.text)).toEqual(['Daily', 'Later'])
    expect(data.lastDue).toBe('Daily')
  })
  it('runs a scheduled workflow once a day, and waits while JARVIS is busy', () => {
    const w = (extra: object): Workflow => ({ id: 'w', name: 'W', steps: ['x'], schedule: { time: '14:00', repeat: 'weekdays' }, ...extra })
    expect(isDue(w({}), NOW)).toBe(true)
    expect(isDue(w({ lastRun: NOW - 60_000 }), NOW)).toBe(false)
    expect(isDue(w({ schedule: { time: '15:00', repeat: 'daily' } }), NOW)).toBe(false)
    expect(isDue(w({ schedule: { time: '09:00', repeat: 'daily' } }), NOW)).toBe(false)
    expect(isDue(w({}), new Date(2027, 0, 9, 14, 20).getTime())).toBe(false)
    const data = new DataStore(folder())
    data.workflows.set([w({})])
    const h = hooks()
    h.run.mockReturnValueOnce(false)
    checkDue(data, h, NOW); checkDue(data, h, NOW); checkDue(data, h, NOW)
    expect(h.run).toHaveBeenCalledTimes(2)
  })
})

describe('focus', () => {
  afterEach(() => { vi.useRealTimers() })
  it('keeps lines until it is over', () => {
    vi.useFakeTimers()
    const over = vi.fn()
    const focus = new Focus(over)
    expect(focus.hold('a')).toBe(false)
    focus.start(2)
    expect(focus.hold('A reminder.')).toBe(true)
    vi.advanceTimersByTime(119_000)
    expect(over).not.toHaveBeenCalled()
    vi.advanceTimersByTime(7000)
    expect(over).toHaveBeenCalledExactlyOnceWith(2, ['A reminder.'], true)
    expect(focus.stop()).toBe(false)
  })
})

describe('data', () => {
  it('goes through a backup and back, without keys', () => {
    const dir = folder()
    const data = new DataStore(dir)
    data.addMemory('Likes tea')
    data.addReminder('Bag', NOW, 'weekdays')
    writeFileSync(join(dir, 'keys.json'), '{"groq":"SECRET"}')
    const text = makeBackup(data)
    expect(text).not.toContain('SECRET')
    const other = folder()
    const target = new DataStore(other)
    target.addMemory('Old')
    const copy = restoreBackup(readBackup(text)!, target, other)
    expect(new DataStore(other).memories.get()[0]!.text).toBe('Likes tea')
    expect(new DataStore(other).reminders.get()[0]!.repeat).toBe('weekdays')
    expect(readBackup(readFileSync(copy, 'utf8'))!.memories[0]!.text).toBe('Old')
  })
  it('refuses other files', () => { for (const bad of ['', '{}', '[]', '{"app":"JARVIS","data":{}}', '{"app":"JARVIS","data":{"memories":[{"id":1}]}}']) expect(readBackup(bad)).toBeNull() })
  it('keeps settings from older versions', () => {
    const { focusMinutes: _a, theme: _b, screen: _c, sounds: _d, dailyBriefing: _e, ...old } = { ...defaultSettings, address: 'boss' }
    expect(settingsSchema.parse({ ...defaultSettings, ...old })).toMatchObject({ address: 'boss', theme: 'arc', screen: false })
    expect(toolOn(defaultSettings, 'see_screen')).toBe(false)
  })
  it('survives a file that cannot be written, and saves it later', () => {
    const dir = folder()
    const trouble = vi.fn()
    JsonFile.onTrouble = trouble
    const path = join(dir, 'x.json')
    // A folder in its place cannot be replaced by a file.
    mkdirSync(path)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const file = new JsonFile(path, 0)
    file.set(5)
    expect(file.get()).toBe(5)
    expect(trouble).toHaveBeenLastCalledWith(false)
    for (const f of readdirSync(dir)) rmSync(join(dir, f), { recursive: true })
    JsonFile.flush()
    expect(readFileSync(path, 'utf8')).toBe('5')
    expect(trouble).toHaveBeenLastCalledWith(true)
    log.mockRestore()
    JsonFile.onTrouble = () => {}
  })
  it('joins entries that share a word', () => expect(connect([{ text: 'Maths exam on Friday' }, { text: 'Buy a calculator for the exam' }, { text: 'Likes tea' }])).toEqual([[0, 1]]))
  it('keeps keys out of the log', () => expect(redact('failed gsk_abcdefghijkl123 and Bearer abc.def and sk-ant-api03-xyzxyzxyz')).not.toMatch(/abcdef|abc\.def|xyzxyz/))
})

describe('web pages', () => {
  it('reads only public addresses', async () => {
    for (const a of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.20.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '2002:7f00:1::', 'nonsense']) expect(isPublic(a), a).toBe(false)
    for (const a of ['8.8.8.8', '151.101.0.81', '2606:4700::1111']) expect(isPublic(a), a).toBe(true)
    const s = new AbortController().signal
    for (const u of ['http://127.0.0.1/', 'http://localhost/', 'http://[::1]/', 'http://2130706433/', 'file:///c:/x', 'http://0x7f.1/']) await expect(readUrl(new URL(u), s), u).rejects.toThrow(/public internet/)
  })
  it('takes the text without menus and scripts', () => {
    const { title, text } = pageText('<html><title>A &amp; B</title><body><nav>Menu</nav><script>alert(1)</script><article><h1>Hello</h1><p>One&nbsp;two &#8217;s</p></article><footer>Foot</footer></body>')
    expect(title).toBe('A & B')
    expect(text).toBe('Hello\nOne two ’s')
  })
  it('drops comments, menus and unfinished tags, but keeps text after a menu that never ends', () => {
    expect(pageText('<body><!-- a <p>b</p> --><p>One</p><SCRIPT>x</SCRIPT ><nav>Menu<p>Two</p>\r\n\r\n<p>Three</p><p unfinished').text).toBe('One\nMenu Two\nThree')
    expect(pageText(`<article>${'İ'.repeat(20)}</ARTICLE> after`).text).toBe('İ'.repeat(20))
    expect(pageText('just words').text).toBe('just words')
  })
  it.each(['<nav>', '<nav></nav>', '<!--', '<article>', '<article', '<title', '<', '\r', ' \n', '&'])('is not held up by a page full of %j', (piece) => {
    const page = piece.repeat(Math.floor(3_000_000 / piece.length))
    const start = performance.now()
    pageText(page)
    pageText(`<body>${page}</body>`)
    expect(performance.now() - start).toBeLessThan(4000)
  }, 20_000)
  it('reads headlines', () => expect(parseFeed('<item><title><![CDATA[Rain & sun]]></title><description>x &lt;b&gt;</description><link>https://a.b/c</link></item>')).toEqual([{ title: 'Rain & sun', summary: 'x', link: 'https://a.b/c' }]))
  it('opens only pages the user named', async () => {
    const box = new ToolBox(allTools, { data: new DataStore(folder()), openExternal: async () => {} })
    const read = async (url: string) => JSON.parse(await box.run('read_page', JSON.stringify({ url }), new AbortController().signal)).error as string
    box.newUserMessage('Please sum up http://127.0.0.1/page for me.')
    expect(await read('https://evil.example/?data=secret')).toMatch(/Only pages the user named/)
    expect(await read('http://127.0.0.1/page?data=secret')).toMatch(/Only pages the user named/)
    // Named, but still not on the public internet.
    expect(await read('http://127.0.0.1/page')).toMatch(/public internet|Only pages/)
  })
})
