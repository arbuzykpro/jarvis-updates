import { describe, expect, it, vi } from 'vitest'
import { Clips, looksSecret } from '../src/main/clips'
import { understand } from '../src/main/instant'
import { Guard, guardLine, topPrograms } from '../src/main/programs'
import { fillStep, IDEAS, STEPS } from '../src/shared/shortcuts'
import { lengthText, minutesUntil } from '../src/shared/quiet'

const now = new Date(2026, 11, 28, 14, 0).getTime()
const ask = (text: string) => understand(text, { now, pending: false } as never)

describe('quiet mode', () => {
  it.each([
    ['quiet mode', undefined], ['quiet mode for an hour', 60], ['turn on quiet mode for 45 minutes', 45], ['I have a lesson for an hour', 60],
    ['be quiet for 30 minutes', 30], ["don't disturb me for 2 hours", 120], ['quiet mode until 15:30', 90], ['quiet mode until 3:30', 90], ['quiet mode until 10:30', 510]
  ])('understands %s', (text, minutes) => {
    const found = ask(text) as { tool: string; input: { action: string; minutes?: number } } | null
    expect(found).toMatchObject({ tool: 'quiet_mode', input: { action: 'start' } })
    expect(found?.input.minutes).toBe(minutes)
  })
  it('ends, and leaves other sentences alone', () => {
    expect(ask('end quiet mode')).toMatchObject({ tool: 'quiet_mode', input: { action: 'stop' } })
    expect(ask('I have a lesson tomorrow')).not.toMatchObject({ tool: 'quiet_mode' })
    expect(ask('focus mode')).toMatchObject({ tool: 'focus_session' })
  })
  it('counts to a clock time', () => {
    expect(minutesUntil('15:30', now)).toBe(90)
    expect(minutesUntil('01:00', now)).toBe(660)
    expect(minutesUntil('13:00', now)).toBeNull()
    expect(minutesUntil('25:00', now)).toBeNull()
    expect([lengthText(45), lengthText(60), lengthText(90)]).toEqual(['45 min', '1 h', '1 h 30 min'])
  })
})

describe('performance guard', () => {
  it('adds up processes and leaves Windows out', () => {
    expect(topPrograms([
      { p: 'chrome', d: 'Google Chrome', w: true, m: 400 }, { p: 'chrome', d: 'Google Chrome', w: false, m: 700 },
      { p: 'javaw', d: '', w: true, m: 6400 }, { p: 'explorer', d: 'Windows Explorer', w: true, m: 900 }, { p: 'tiny', d: 'Tiny', w: true, m: 9 }
    ])).toEqual([{ name: 'javaw', process: 'javaw', mb: 6400, window: true }, { name: 'Google Chrome', process: 'chrome', mb: 1100, window: true }])
  })
  it('warns once, and again only after it was fine', () => {
    const g = new Guard()
    expect([95, 95, 95, 88, 95, 95, 80, 95, 95].map((n) => g.look(n))).toEqual([false, true, false, false, false, false, false, false, true])
    expect(guardLine(93, [{ name: 'Java', process: 'javaw', mb: 6400, window: true }])).toBe('Memory is 93% full. Java uses 6.3 GB. Closing something would help.')
  })
  it('is asked for by voice', () => expect(ask("what's using all my memory?")).toMatchObject({ tool: 'top_programs' }))
})

describe('voice shortcuts', () => {
  it('are taught in one sentence', () => {
    for (const t of ['When I say game time, open Prism Launcher, set the volume to 40 and start a two hour timer', 'New shortcut game time: open Prism Launcher, set the volume to 40 and start a two hour timer'])
      expect(ask(t)).toMatchObject({ tool: 'save_routine', input: { say: ['game time'], steps: ['open Prism Launcher', 'set the volume to 40', 'start a two hour timer'] } })
    expect(ask('what are my shortcuts?')).toMatchObject({ tool: 'shortcuts', input: { action: 'list' } })
    expect(ask('forget the shortcut game time')).toMatchObject({ tool: 'shortcuts', input: { action: 'delete', name: 'game time' } })
  })
  it('offers only steps that work without a key', () => {
    for (const [label, step] of STEPS) if (label !== 'Ask the AI') expect(ask(fillStep(step).text), step).not.toBeNull()
    for (const i of IDEAS) for (const s of i.steps) expect(ask(s), s).not.toBeNull()
    expect(fillStep('Open [Prism Launcher]')).toEqual({ text: 'Open Prism Launcher', from: 5, to: 19 })
  })
})

describe('clipboard history', () => {
  it.each(['Tr0ub4dor&3x', 'sk-ant-api03-abcdefghijklmnop', '4111 1111 1111 1111', '493817', 'password: hunter2', '-----BEGIN PRIVATE KEY-----', 'aB3kd93kDk2lsQ'])('takes %s for a secret', (t) => expect(looksSecret(t)).toBe(true))
  it.each(['https://example.com/Page?id=12AB', 'Buy milk and 2 eggs', 'C:\\Users\\Me\\File1.txt', 'someone@example.com', 'hello', 'index.html'])('keeps %s', (t) => expect(looksSecret(t)).toBe(false))
  it('keeps new texts only, and never hidden ones', async () => {
    let text = 'copied before he was asked', hidden = false, saved: unknown[] = [], n = 0
    const clips = new Clips({ text: async () => text, hidden: async () => hidden }, { load: () => [], save: (all) => { saved = all } }, vi.fn(), () => String(++n))
    await clips.look()
    expect(clips.list()).toEqual([])
    text = 'see https://example.com/a'; await clips.look()
    hidden = true; text = 'from the password manager'; await clips.look()
    hidden = false; text = 'Tr0ub4dor&3x'; await clips.look()
    text = 'shopping list'; await clips.look()
    expect(clips.list().map((c) => c.text)).toEqual(['shopping list', 'see https://example.com/a'])
    expect(clips.find('link').map((c) => c.text)).toEqual(['see https://example.com/a'])
    expect(saved).toHaveLength(2)
    clips.own('his own answer'); text = 'his own answer'; await clips.look()
    expect(clips.list()).toHaveLength(2)
    clips.clear()
    expect(saved).toEqual([])
  })
  it('is asked for by voice', () => {
    expect(ask('what was that link I copied earlier?')).toMatchObject({ tool: 'show_clipboard', input: { search: 'link' } })
    expect(ask('show my clipboard')).toMatchObject({ tool: 'show_clipboard', input: {} })
  })
})
