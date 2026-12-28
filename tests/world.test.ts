import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { accentPrompt, ACCENT_NAMES, compare, fixHeard, MAX_CORRECTIONS, PAUSES, PRACTICE, withCorrection } from '../src/shared/accent'
import { readQuakes, readStation, sayQuakes, seaAt, stationAt, stationTimes, sunAt, sunHeight } from '../src/shared/live'
import { contrast, findTheme, fitTheme, surprise, themeColours, THEMES, type OwnTheme } from '../src/shared/theme'
import { addUsage, dayKey, findApp, reached, sayUsage, setLimit, together, total, type UsageLog } from '../src/shared/usage'
import { defaultSettings, settingsSchema } from '../src/shared/types'
import { understand } from '../src/main/instant'
import { speechHints, transcribe, whisperPrompt } from '../src/main/listen'
import { whereIs } from '../src/main/live'
import { counts, readLook, ScreenTime } from '../src/main/screentime'
import { ToolBox, type Host } from '../src/main/toolbox'
import { allTools } from '../src/main/tools'
import { DataStore } from '../src/main/data'
import { FRAME, Segmenter } from '../src/renderer/src/segmenter'

const say = (text: string) => understand(text, { now: Date.now(), city: '', address: 'sir', waiting: false })
const folder = () => mkdtempSync(join(tmpdir(), 'jarvis-'))

describe('accents', () => {
  const known = [{ heard: 'prison lunch', meant: 'Prism Launcher' }, { heard: 'prison', meant: 'prism' }, { heard: 'sink', meant: 'think' }, { heard: "don't bass", meant: 'Dota' }]
  it('puts misheard words right, longest first and whole words only', () => {
    expect(fixHeard('Open prison lunch, please.', known)).toBe('Open Prism Launcher, please.')
    expect(fixHeard('Prison Lunch now', known)).toBe('Prism Launcher now')
    expect(fixHeard('I am sinking in the sink', known)).toBe('I am sinking in the think')
    expect(fixHeard('start don’t bass', known)).toBe('start Dota')
    expect(fixHeard('відкрий стім', [{ heard: 'стім', meant: 'Steam' }])).toBe('відкрий Steam')
  })
  it('corrects once only, and takes signs literally', () => {
    expect(fixHeard('a b', [{ heard: 'a', meant: 'b' }, { heard: 'b', meant: 'a' }])).toBe('B a')
    expect(fixHeard('say x', [{ heard: 'x', meant: '$& $1' }])).toBe('say $& $1')
    expect(fixHeard('hello', [{ heard: '...', meant: 'oops' }])).toBe('hello')
  })
  it('keeps the list sensible', () => {
    expect(withCorrection([], 'Steam', 'steam.')).toBeNull()
    expect(withCorrection([], ' ', 'x')).toBeNull()
    expect(withCorrection(known, 'PRISON.', 'Prism')!.filter((c) => /^prison$/i.test(c.heard))).toEqual([{ heard: 'PRISON', meant: 'Prism' }])
    let all: { heard: string; meant: string }[] = []
    for (let i = 0; i < 80; i++) all = withCorrection(all, `word${i}`, 'x')!
    expect(all).toHaveLength(MAX_CORRECTIONS)
    expect(settingsSchema.safeParse({ ...defaultSettings, corrections: all }).success).toBe(true)
  })
  it('compares what was read with what was heard', () => {
    expect(compare(PRACTICE[0], 'Set the volume to 33%.')).toMatchObject({ wrong: [], right: 6, of: 6 })
    expect(compare(PRACTICE[1], 'Remind me to vosh the white van on Tursday.').wrong).toEqual([{ heard: 'vosh', meant: 'wash' }, { heard: 'tursday', meant: 'thursday' }])
    expect(compare(PRACTICE[4], 'Add bread cheese and 3 red apples to my list').wrong).toEqual([])
    expect(compare('open steam', '')).toMatchObject({ right: 0, of: 2, wrong: [] })
  })
  it('tells the AI and the listening services about it', async () => {
    expect(accentPrompt('none')).toEqual([])
    expect(accentPrompt('uk')[1]).toContain('with a Ukrainian accent')
    expect(accentPrompt('it')[1]).toContain('with an Italian accent')
    for (const a of ACCENT_NAMES) expect(accentPrompt(a).join('').length).toBeLessThan(1300)
    const settings = { ...defaultSettings, accent: 'uk' as const, speechLanguage: 'en' as const, corrections: known }
    const hints = speechHints(settings, ['Steam'])
    expect(hints.names).toEqual(['Dota', 'think', 'prism', 'Prism Launcher', 'Steam'])
    expect(whisperPrompt(hints)).toContain('Prism Launcher')
    const sent = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ choices: [{ message: { content: 'Open Steam' } }] }))
    await transcribe('gemini', 'fish', { has: (n) => n === 'gemini', get: () => 'k' }, new Uint8Array(50), AbortSignal.timeout(5000), hints)
    expect(String(sent.mock.calls[0]![1]!.body)).toContain('The accent is Ukrainian')
    sent.mockRestore()
  })
  it('waits longer when that is wished', () => {
    const quiet = (ms: number) => {
      const s = new Segmenter()
      s.pause = ms
      s.setMode('listen')
      const frame = new Float32Array(FRAME)
      for (let i = 0; i < 30; i++) s.feed(frame, 0.9, 0.1)
      let n = 1
      while (!s.feed(frame, 0, 0)) n++
      return n * 32
    }
    expect(quiet(PAUSES.short)).toBeLessThan(640)
    expect(quiet(PAUSES.longest)).toBeGreaterThan(1850)
  })
})

describe('the live world', () => {
  // Real answers of the station service on 27 December 2026.
  const row = (timestamp: number, latitude: number, longitude: number, altitude: number, velocity: number) => ({ timestamp, latitude, longitude, altitude, velocity })
  const raw = [row(1798444635, -50.92192, 127.219996, 435.04, 27539.97), row(1798444035, -43.041893, 72.900134, 428.92, 27558.34)]
  it('knows where the sun is', () => {
    const sun = sunAt(1798444035_000)
    expect(sun.lat).toBeCloseTo(-23.2747, 1)
    expect(sun.lon).toBeCloseTo(63.5456, 1)
    expect(sunHeight(sun.lon, sun.lat, sun)).toBeCloseTo(90, 1)
    expect(sunHeight(sun.lon + 180, -sun.lat, sun)).toBeCloseTo(-90, 1)
  })
  it('follows the station between two known places', () => {
    const fixes = readStation(raw)
    const middle = stationAt(fixes, 1798444335)!
    expect(middle.lat).toBeCloseTo(-50.6095, 0)
    expect(Math.abs(middle.lon - 97.7934)).toBeLessThan(0.3)
    expect(stationAt(fixes, 1798444035)!.lon).toBeCloseTo(72.9001, 3)
    expect(stationAt(fixes, 1798449999)).toBeNull()
    expect(stationAt([], 1)).toBeNull()
    expect(stationTimes(1798444035_000)).toHaveLength(10)
  })
  it('leaves out what makes no sense', () => {
    expect(readStation({ error: 'x' })).toEqual([])
    expect(readStation([{ timestamp: 'x' }, null])).toEqual([])
    expect(readQuakes(null)).toEqual([])
    const quake = (mag: unknown, place: unknown, c: unknown[]) => ({ properties: { mag, place, time: 1 }, geometry: { coordinates: c } })
    const list = readQuakes({ features: [quake(3, 'A', [1, 2, 3]), quake(null, 'B', [1, 2, 3]), quake(6.1, '27 km NNW of Coquimbo, Chile', [-71, -29, 40]), quake(4, 'C', []), {}] })
    expect(list.map((q) => q.size)).toEqual([6.1, 3])
    expect(sayQuakes(list)).toBe('2 earthquakes were reported in the last day. The strongest had a magnitude of 6.1, 27 kilometres north-north-west of Coquimbo, Chile. Then 3.0, A.')
    expect(sayQuakes([])).toMatch(/^No earthquake/)
  })
  it('names countries and seas', async () => {
    expect(await whereIs(30.5, 50.4)).toBe('Ukraine')
    expect(await whereIs(-150, 5)).toBe('the North Pacific')
    expect(seaAt(75, -30)).toBe('the Indian Ocean')
  })
})

describe('themes', () => {
  it('stay readable whatever is asked for', () => {
    const odd = [{ a: '#000000', b: '#000000', h: '#000000', bg: '#ffffff' }, { a: '#0000ff', b: '#ff0000', h: '#00ff00', bg: '#777777' }, ...Array.from({ length: 60 }, () => surprise())]
    for (const t of odd) {
      const f = fitTheme(t), c = themeColours({ id: 'my-abcd', name: 'x', ...t })
      expect(contrast(f.a, f.bg)).toBeGreaterThanOrEqual(8)
      expect(contrast(f.h, f.bg)).toBeGreaterThanOrEqual(8)
      expect(contrast(c['--dim']!, f.bg)).toBeGreaterThanOrEqual(7)
      expect(contrast('#000000', f.bg)).toBeLessThan(1.13)
      for (const v of Object.values(c)) expect(v).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
  it('are found by name, the own ones first', () => {
    const own: OwnTheme[] = [{ id: 'my-abcd', name: 'Tokyo Sunset', a: '#ffffff', b: '#ffffff', h: '#ffffff', bg: '#000000' }]
    expect(findTheme('the tokyo sunset theme', own)?.id).toBe('my-abcd')
    expect(findTheme('sunset', own)?.id).toBe('sunset')
    expect(findTheme('gold', [])?.name).toBe(THEMES.gold)
    expect(findTheme('banana', own)).toBeNull()
  })
  it('are kept, and unknown ones do no harm', () => {
    expect(settingsSchema.safeParse({ ...defaultSettings, theme: 'my-abcd1234' }).success).toBe(true)
    for (const theme of ['toString', 'x" onload', '']) expect(settingsSchema.safeParse({ ...defaultSettings, theme }).success).toBe(false)
    expect(settingsSchema.parse(defaultSettings)).toEqual(defaultSettings)
  })
})

describe('screen time', () => {
  const now = new Date(2026, 11, 28, 15).getTime()
  const line = (idle: number, playing: number, ...parts: string[]) => `${idle} ${playing} ${Buffer.from(parts.join('\n')).toString('base64')}`
  it('reads the helper', () => {
    expect(readLook(line(3, 0, 'chrome', 'Google Chrome', 'Chrome_WidgetWin_1'))).toEqual({ app: 'Google Chrome', idle: 3, playing: false })
    expect(readLook(line(3, 0, 'javaw', 'OpenJDK Platform binary', 'GLFW30'))?.app).toBe('Minecraft')
    expect(readLook(line(3, 0, 'game', '', 'x'))?.app).toBe('game')
    for (const bad of ['', 'junk', line(3, 0, 'LockApp', '', ''), line(3, 0, '', '', '')]) expect(readLook(bad)).toBeNull()
  })
  it('does not count when nobody is there', () => {
    expect(counts({ app: 'x', idle: 30, playing: false })).toBe(true)
    expect(counts({ app: 'x', idle: 600, playing: false })).toBe(false)
    expect(counts({ app: 'x', idle: 600, playing: true })).toBe(true)
    expect(counts({ app: 'x', idle: 20_000, playing: true })).toBe(false)
  })
  it('adds up, forgets old days and finds programs', () => {
    let log: UsageLog = { '2026-01-01': { Old: 5 }, [dayKey(now, 1)]: { Steam: 600 } }
    log = addUsage(addUsage(log, 'Steam', 90, now), 'Google Chrome', 3600, now)
    expect(Object.keys(log)).toHaveLength(2)
    expect(total(log[dayKey(now)])).toBe(3690)
    expect(together(log, now, 7).Steam).toBe(690)
    expect(findApp(log, 'chrome')).toBe('Google Chrome')
    expect(findApp(log, 'word')).toBeNull()
    expect(sayUsage(log[dayKey(now)], 'today')).toBe('You were at the computer for 1 hour and 2 minutes today: 1 hour in Google Chrome and 2 minutes in Steam.')
    expect(reached([{ app: '*', minutes: 61 }, { app: 'steam', minutes: 2 }], log[dayKey(now)])).toEqual([{ app: '*', minutes: 61 }])
    expect(setLimit([{ app: 'Steam', minutes: 5 }], 'steam', null)).toEqual([])
  })
  it('mentions a limit once, also after a restart, and never counts sleep', () => {
    const dir = folder()
    const over = vi.fn()
    const time = new ScreenTime(dir, () => [{ app: 'Steam', minutes: 1 }], over)
    let at = now
    time.look(null, at)
    for (let i = 0; i < 14; i++) time.look({ app: 'Steam', idle: 0, playing: false }, at += 5000)
    expect(over).toHaveBeenCalledTimes(1)
    time.look({ app: 'Steam', idle: 0, playing: false }, at += 8 * 3600_000)
    expect(total(time.usage[dayKey(at)])).toBeLessThan(90)
    const again = new ScreenTime(dir, () => [{ app: 'Steam', minutes: 1 }], over)
    expect(total(again.usage[dayKey(now)])).toBeGreaterThan(55)
    again.look(null, now + 100_000)
    again.look({ app: 'Steam', idle: 0, playing: false }, now + 105_000)
    expect(over).toHaveBeenCalledTimes(1)
    again.clear()
    expect(JSON.parse(readFileSync(join(dir, 'screen-time.json'), 'utf8')).log).toEqual({})
  })
})

describe('new commands and tools', () => {
  const run = (host: Partial<Host>, name: string, input: unknown) => new ToolBox(allTools, { data: new DataStore(folder()), openExternal: async () => {}, host: host as Host }).run(name, JSON.stringify(input), AbortSignal.timeout(5000)).then((r) => JSON.parse(r))
  it('understands the new sentences', () => {
    const tool = (t: string) => { const f = say(t); return f && 'tool' in f ? [f.tool, f.input] : null }
    expect(tool('Where is the space station?')).toEqual(['live_world', { show: ['station'] }])
    expect(tool('show me the ISS')).toEqual(['live_world', { show: ['station'] }])
    expect(tool('Were there any earthquakes today?')).toEqual(['live_world', { show: ['quakes'] }])
    expect(tool('where is it night right now')).toEqual(['live_world', { show: ['night'] }])
    expect(tool('show me the live map')?.[1]).toEqual({ show: ['night', 'station', 'quakes'] })
    expect(tool('what is my screen time')).toEqual(['screen_time', { when: 'today' }])
    expect(tool('how long did I play Minecraft yesterday')).toEqual(['screen_time', { when: 'yesterday', app: 'Minecraft' }])
    expect(tool('limit Steam to 1 hour a day')).toEqual(['screen_time', { action: 'limit', minutes: 60, app: 'Steam' }])
    expect(tool('limit my screen time to 3 hours')).toEqual(['screen_time', { action: 'limit', minutes: 180 }])
    for (const t of ['switch to the sunset theme', 'change the theme to sunset', 'use the sunset theme', 'set your theme to sunset']) expect(tool(t)).toEqual(['theme', { action: 'use', name: 'sunset' }])
  })
  it('leaves other sentences alone', () => {
    for (const t of ['tell me about the history of earthquakes in Japan', 'make a theme like a sunset over Tokyo', 'how long have I used my old phone']) { const f = say(t); expect(f && 'tool' in f && ['live_world', 'screen_time', 'theme'].includes(f.tool)).toBeFalsy() }
  })
  it('makes and uses themes', async () => {
    const make = vi.fn(), use = vi.fn()
    const themes = { own: () => [], use, make }
    expect(await run({ themes }, 'theme', { action: 'use', name: 'aurora' })).toEqual({ now: 'Aurora' })
    expect(use).toHaveBeenCalledWith('aurora')
    expect((await run({ themes }, 'theme', { action: 'use', name: 'banana' })).error).toContain('banana')
    expect((await run({ themes }, 'theme', { action: 'make', name: 'Tokyo' })).error).toContain('Give main')
    expect((await run({ themes }, 'theme', { action: 'make', name: 'Tokyo', main: 'red;}', second: '#112233', highlight: '#112233', background: '#112233' })).error).toContain('Invalid')
    await run({ themes }, 'theme', { action: 'make', name: 'Tokyo', main: '#ff8844', second: '#aa2266', highlight: '#88eeff', background: '#0a0408' })
    expect(make).toHaveBeenCalledWith({ name: 'Tokyo', a: '#ff8844', b: '#aa2266', h: '#88eeff', bg: '#0a0408' })
  })
  it('answers about screen time only when it is on', async () => {
    let limits: { app: string; minutes: number }[] = []
    const screenTime = { on: () => true, log: () => ({ [dayKey(Date.now())]: { Steam: 1200 } }), limits: () => limits, setLimits: (l: typeof limits) => { limits = l } }
    expect((await run({ screenTime }, 'screen_time', { app: 'steam' })).said).toBe('You used Steam for 20 minutes today.')
    expect((await run({ screenTime }, 'screen_time', { action: 'limit', app: 'steam', minutes: 30 })).said).toContain('Steam for 30 minutes')
    expect(limits).toEqual([{ app: 'Steam', minutes: 30 }])
    expect((await run({ screenTime }, 'screen_time', { action: 'limit', app: 'banana', minutes: 30 })).error).toContain('banana')
    expect((await run({ screenTime: { ...screenTime, on: () => false } }, 'screen_time', {})).error).toContain('off')
    expect((await run({}, 'screen_time', {})).error).toContain('Windows only')
  })
})
