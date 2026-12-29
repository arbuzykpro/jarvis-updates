import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { diagnose, sayFindings, type Vitals } from '../src/main/doctor'
import { Finder, fits, RUNS } from '../src/main/finder'
import { understand } from '../src/main/instant'
import { Limits, limits, pickAi, waitSeconds } from '../src/main/limits'
import { Rules } from '../src/main/rules'
import { sourcesIn } from '../src/main/search'
import { ToolBox } from '../src/main/toolbox'
import { Workshop } from '../src/main/workshop'
import { readFind } from '../src/shared/finder'
import { readRule, sameApp, sayRule, type Rule } from '../src/shared/rules'
import { dayKey } from '../src/shared/usage'
import { compared, sayWeek, week } from '../src/shared/weekly'

const s = { now: Date.now(), city: '', address: 'sir', waiting: false } as any
describe('limits', () => {
  it('reads the headers', () => {
    expect(waitSeconds('2m59.56s')).toBeCloseTo(179.56); expect(waitSeconds('7.66s')).toBeCloseTo(7.66); expect(waitSeconds('1h3m')).toBe(3780); expect(waitSeconds('250ms')).toBeCloseTo(0.25); expect(waitSeconds(null)).toBe(0)
    const l = new Limits(); l.keep({ day: dayKey(Date.now()), used: {} }, () => {})
    l.note('Groq', 'openai/gpt-oss-120b', new Headers({ 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '40', 'x-ratelimit-reset-requests': '2h', 'x-ratelimit-limit-tokens': '8000', 'x-ratelimit-remaining-tokens': '2000' }))
    l.used('Groq', 'openai/gpt-oss-120b', 1200); l.used('Groq', 'openai/gpt-oss-120b', 300)
    expect(l.rows()).toEqual([{ service: 'Groq', model: 'gpt-oss-120b', left: 40, most: 100, minute: 25, tokens: 1500, requests: 2, back: 0 }])
    l.note('Groq', 'openai/gpt-oss-120b', new Headers({ 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '0', 'x-ratelimit-reset-requests': '2h' }))
    expect(l.rows()[0]!.back).toBeGreaterThan(Date.now() + 7_000_000)
  })
  it('lets another AI help out, and a paid one only when that is allowed', () => {
    limits.forget()
    const keys = (...k: string[]) => (ai: string) => k.includes(ai), rest = () => ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'].forEach((m) => limits.rest(m, Date.now() + 60_000))
    expect(pickAi('groq', 'free', keys('groq', 'gemini'))).toBe('groq'); rest()
    expect(pickAi('groq', 'free', keys('groq', 'gemini', 'claude'))).toBe('gemini'); expect(pickAi('groq', 'off', keys('groq', 'gemini'))).toBe('groq')
    expect(pickAi('groq', 'free', keys('groq', 'claude'))).toBe('groq'); expect(pickAi('groq', 'all', keys('groq', 'claude'))).toBe('claude')
    limits.forget(); expect(pickAi('groq', 'free', keys('groq', 'gemini'))).toBe('groq')
  })
})
it('collects the sources of a search', () => {
  expect(sourcesIn([{ search_results: { results: [{ url: 'https://a.com/x', title: 'A' }, { url: 'javascript:1', title: 'no' }] } }], 'See https://a.com/x and (https://b.org/y).')).toEqual([{ title: 'A', url: 'https://a.com/x' }, { title: '', url: 'https://b.org/y' }])
})
describe('rules', () => {
  it('are understood', () => {
    const said = (t: string) => { const r = readRule(t); return r && [r.when, r.then] }
    expect(said('When I open Minecraft, turn on quiet mode for 1 hour')).toEqual([{ kind: 'open', app: 'Minecraft' }, { kind: 'do', text: 'turn on quiet mode for 1 hour' }])
    expect(said('when the battery is under 20%, tell me on my iPhone')).toMatchObject([{ kind: 'battery', below: 20 }, { kind: 'phone' }])
    expect(said('Whenever I close Discord pause the music')).toEqual([{ kind: 'close', app: 'Discord' }, { kind: 'do', text: 'pause the music' }])
    expect(said('If I unplug the charger, say save your work')).toEqual([{ kind: 'power', plugged: false }, { kind: 'say', text: 'Save your work' }])
    for (const no of ['When I say good night, set the volume to 10', 'When is my birthday', 'When I open it, close it', 'If I was rich what would you do']) expect(readRule(no), no).toBeNull()
    expect(said('Every weekday at 9 pm, pause the music')).toEqual([{ kind: 'time', at: '21:00', weekdays: true }, { kind: 'do', text: 'pause the music' }])
    expect(understand('When I open Steam, set the volume to 30', s)).toMatchObject({ tool: 'automatic_rule' }); expect(understand('When I say good night, set the volume to 10', s)).toMatchObject({ tool: 'save_routine' })
  })
  it('run once, when something happens', async () => {
    let names = ['explorer', 'Steam'], power = { percent: 50, plugged_in: false }; const ran: string[] = []
    const rules: Rule[] = [{ id: '1', when: { kind: 'open', app: 'minecraft' }, then: { kind: 'do', text: 'a' } }, { id: '2', when: { kind: 'close', app: 'steam' }, then: { kind: 'do', text: 'b' } }, { id: '3', when: { kind: 'battery', below: 20 }, then: { kind: 'say', text: 'c' } }, { id: '4', when: { kind: 'open', app: 'steam' }, then: { kind: 'do', text: 'd' }, off: true }, { id: '5', when: { kind: 'open', app: 'steam' }, then: { kind: 'do', text: 'e' } }]
    const start = new Date(2026, 11, 29, 20, 59, 50).getTime(), r = new Rules({ rules: () => rules, running: async () => names, battery: async () => power, act: (x) => ran.push(x.id) }, start)
    rules.push({ id: 't', when: { kind: 'time', at: '21:00', weekdays: true }, then: { kind: 'say', text: 'x' } })
    await r.look(start + 1000); expect(ran).toEqual([])
    names = ['explorer', 'javaw', 'Minecraft 1.21']; power = { percent: 19, plugged_in: false }; await r.look(start + 15_000); expect(ran.sort()).toEqual(['1', '2', '3', 't'])
    await r.look(start + 30_000); expect(ran).toHaveLength(4)
  })
  it('tell programs apart', () => { expect(sameApp('Code', ['Visual Studio Code'])).toBe(true); expect(sameApp('steam', ['steamwebhelper'])).toBe(false); expect(sayRule(readRule('when I open Steam, set the volume to 30')!)).toBe('When you open Steam, set the volume to 30') })
})
describe('files', () => {
  it('are asked for in plain words', () => {
    expect(readFind('find the PDF I downloaded yesterday')).toEqual({ words: '', kind: 'pdf', days: 2 }); expect(readFind('where is my file called budget')).toEqual({ words: 'budget' })
    expect(readFind('find my homework document')).toEqual({ words: 'homework', kind: 'document' }); expect(readFind('show me the photos from last week')).toEqual({ words: '', kind: 'picture', days: 14 })
    for (const no of ['where is Paris', 'find a good restaurant', 'show me the map', 'where are my keys', 'show me my tasks']) expect(readFind(no), no).toBeNull()
  })
  it('are found by name, kind and age, and only in the given folders', async () => {
    const root = mkdtempSync(join(tmpdir(), 'jarvis-find-')); mkdirSync(join(root, 'a/node_modules'), { recursive: true }); mkdirSync(join(root, 'b'))
    for (const f of ['a/Budget 2026.xlsx', 'a/node_modules/budget.txt', 'a/old budget.pdf', 'a/Übung.pdf', 'b/budget.txt']) writeFileSync(join(root, f), 'x')
    const f = new Finder(() => [join(root, 'a')])
    expect((await f.find({ words: 'budget' })).map((h) => h.name)).toEqual(['Budget 2026.xlsx', 'old budget.pdf']); expect((await f.find({ words: 'ubung', kind: 'pdf' })).map((h) => h.name)).toEqual(['Übung.pdf'])
    const [hit] = await f.find({ words: '2026', days: 1 }); expect(f.path(hit!.id)).toBe(join(root, 'a', 'Budget 2026.xlsx')); expect(hit!.folder).toBe('a'); expect(f.path('nope')).toBeNull()
    expect(fits('holiday_photo.jpg', 'photo holiday')).toBe(2); for (const bad of ['a.exe', 'b.BAT', 'c.lnk', 'd.ps1']) expect(RUNS.test(bad)).toBe(true); expect(RUNS.test('a.pdf')).toBe(false)
  })
})
describe('the doctor', () => {
  const v: Vitals = { cpu: 20, ram: 50, freeGb: 200, disk: 40, hours: 5, startup: 3, plan: '381b4222-f694', reboot: false, battery: null, rows: [] }
  it('finds what slows the computer down', () => {
    expect(diagnose(v)).toMatchObject([{ level: 'good' }]); expect(sayFindings(diagnose(v))).toMatch(/^Everything looks fine/)
    const f = diagnose({ ...v, cpu: 99, ram: 92, rows: [{ p: 'game', d: 'My Game', w: true, m: 4000, c: 60 }, { p: 'svchost', d: '', w: false, m: 300, c: 20 }] })
    expect(f[0]).toMatchObject({ level: 'bad', title: 'My Game keeps the processor busy', process: 'game' }); expect(f.find((x) => /svchost/.test(x.title))!.process).toBeUndefined(); expect(f.some((x) => /92% full/.test(x.title))).toBe(true)
    expect(diagnose({ ...v, freeGb: 5, startup: 12, hours: 300, reboot: true }).map((x) => x.link)).toEqual(['storage', 'update', undefined, 'startup'])
  })
  it('answers the question', () => { for (const t of ['Why is my laptop so slow?', 'My laptop is slow', 'why is my computer running slow', 'pc doctor']) expect(understand(t, s), t).toMatchObject({ tool: 'pc_doctor' }); expect(understand('what is using my memory', s)).toMatchObject({ tool: 'top_programs' }) })
})
it('looks back at the week', () => {
  const now = new Date(2026, 11, 29, 20).getTime(), day = 86_400_000
  const facts = { now, address: 'sir', todos: [{ text: 'A', done: true, doneAt: now - day }, { text: 'B', done: true, doneAt: now - 9 * day }, { text: 'C', done: false }], habits: [], focus: [{ at: now - day, minutes: 50 }], usage: { [dayKey(now)]: { Steam: 7200 }, [dayKey(now, 8)]: { Steam: 3600 } } }
  const w = week(facts); expect(w.screen).toEqual([7200, 3600]); expect(w.tasks).toEqual([1, 1]); expect(w.habits).toEqual([null, null]); expect(w.days).toHaveLength(7); expect(w.days[6]!.screen).toBe(7200); expect(w.finished).toEqual(['A'])
  expect(compared([120, 100])).toBe('20% more than the week before'); expect(compared([5, 0])).toBe('')
  expect(sayWeek(facts)).toMatch(/2 hours, 100% more.*Steam.*1 task.*50 minutes.*best day was Monday/); expect(understand('weekly report', s)).toMatchObject({ special: 'week' })
})
it('undoes the last change of a project, and back again', async () => {
  const root = mkdtempSync(join(tmpdir(), 'jarvis-undo-')), shop = new Workshop(root), sig = new AbortController().signal
  const task = async (content: string) => { const box = new ToolBox(shop.tools({ folder: '', files: [] }), {} as any); await box.run('open_project', '{"name":"A"}', sig); await box.run('write_file', JSON.stringify({ path: 'index.html', content }), sig) }
  const now = () => readFileSync(join(root, 'A/index.html'), 'utf8')
  await task('one'); expect(shop.gallery()).toMatchObject([{ name: 'A', files: 1, page: true, cover: 0, undo: false }]); expect(() => shop.undo('A')).toThrow(/no earlier/); expect(() => shop.undo('..')).toThrow()
  await task('two'); shop.setCover('A', Buffer.from('jpeg')); expect(shop.coverOf('A')!.toString()).toBe('jpeg'); expect(shop.gallery()[0]!.files).toBe(1)
  shop.undo('A'); expect(now()).toBe('one'); shop.undo('A'); expect(now()).toBe('two')
  shop.setCover('../x', Buffer.from('x')); expect(existsSync(join(root, '../x'))).toBe(false); expect(shop.coverOf('..')).toBeNull()
})
it('sends the team, and opens the gallery', () => {
  expect(understand('Ask the agent team to make a page about bikes', s)).toMatchObject({ tool: 'start_agent', input: { agent: 'team' } }); expect(understand('show my projects', s)).toMatchObject({ tool: 'show_projects' })
})
