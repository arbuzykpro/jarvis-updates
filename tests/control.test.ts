import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { Assistant } from '../src/main/assistant'
import { clearData } from '../src/main/backup'
import { DataStore } from '../src/main/data'
import { assertAllowed, chooseWindow, frontWindow, parseKeys, readOutcome, riskyControl, riskyKeys, type Win } from '../src/main/desktop'
import { understand } from '../src/main/instant'
import { defineTool, NeedsConfirmation, ToolBox } from '../src/main/toolbox'
import { chooseApp, closeOutcome, type Running } from '../src/main/tools/close_app'
import { Desk } from '../src/shared/document'
import { CONTROL_TOOLS, defaultSettings, toolOn, type AppEvent } from '../src/shared/types'
import { allTools } from '../src/main/tools'

const folder = () => mkdtempSync(join(tmpdir(), 'jarvis-'))
const win = (x: Partial<Win> = {}): Win => ({ handle: '5', title: 'Untitled - Notepad', app: 'Notepad', process: 'Notepad', pid: 7, minimized: false, elevated: false, ...x })

describe('closing programs', () => {
  const apps: Running[] = [{ name: 'Notepad', process: 'notepad', pid: 1, window: true }, { name: 'Malwarebytes', process: 'Malwarebytes', pid: 2, window: false }, { name: 'Windows Explorer', process: 'explorer', pid: 3, window: false }]
  it('uses force only when asked, or when there is no window to close', () => {
    expect(chooseApp(apps, 'notepad', false)).toMatchObject({ app: { pid: 1 }, force: false })
    expect(chooseApp(apps, 'notepad', true)).toMatchObject({ force: true })
    expect(chooseApp(apps, 'malwarebytes', false)).toMatchObject({ app: { pid: 2 }, force: true })
    expect(chooseApp(apps, 'explorer', false)).toBeNull()
    expect(chooseApp(apps, 'photoshop', false)).toBeNull()
  })
  it('calls it closed only when it is', () => {
    expect(closeOutcome('X', 'closed').said).toBe('X is closed.')
    expect(closeOutcome('X', 'background').said).toMatch(/still running/)
    for (const state of ['open', 'refused', 'changed', '', 'anything']) expect(() => closeOutcome('X', state)).toThrow()
  })
  it('understands force', () => expect(understand('force close Malwarebytes', { now: 0, city: '', address: 'sir', waiting: false })).toMatchObject({ tool: 'close_app', input: { name: 'Malwarebytes', force: true } }))
  it.each([['open', /could not close X/], ['closed', /^X is closed\.$/]])('says what really happened after a yes: %s', async (state, answer) => {
    const close = defineTool({ name: 'close_app', description: '', input: z.object({ name: z.string(), force: z.boolean().optional() }), run: async () => new NeedsConfirmation('Close X', async () => closeOutcome('X', state)) })
    const events: AppEvent[] = []
    const data = new DataStore(folder())
    const tools = new ToolBox([close, allTools.find((t) => t.name === 'confirm_action')!], { data, openExternal: async () => {} })
    // With a key as well: the AI must not get the chance to claim something else.
    const assistant = new Assistant({ data, tools, keys: { get: (n) => (n === 'groq' ? 'KEY' : null), has: () => true }, settings: () => defaultSettings, personality: () => '', emit: (e) => events.push(e), line: async () => '', map: () => '' })
    await assistant.text('close X')
    await assistant.text('yes')
    expect(events.flatMap((e) => (e.type === 'sentence' ? [e.text] : [])).slice(1).join(' ')).toMatch(answer)
    expect(events.some((e) => e.type === 'error')).toBe(false)
  })
})

describe('controlling the computer', () => {
  it('is off until allowed', () => {
    for (const name of CONTROL_TOOLS) {
      expect(allTools.some((t) => t.name === name)).toBe(true)
      expect(toolOn(defaultSettings, name)).toBe(false)
      expect(toolOn({ ...defaultSettings, control: true }, name)).toBe(true)
    }
  })
  it('finds windows by program or title', () => {
    const all = [win(), win({ title: 'Inbox - Gmail - Google Chrome', app: 'Google Chrome', process: 'chrome', pid: 8 })]
    expect(chooseWindow(all, 'chrome')?.pid).toBe(8)
    expect(chooseWindow(all, 'gmail')?.pid).toBe(8)
    expect(chooseWindow(all, 'paint')).toBeNull()
  })
  it('stays out of terminals and administrator programs', () => {
    expect(() => assertAllowed(win({ process: 'WindowsTerminal' }), 'type')).toThrow(/commands/)
    expect(() => assertAllowed(win({ process: 'cmd' }), 'keys')).toThrow(/commands/)
    expect(() => assertAllowed(win({ elevated: true }), 'click')).toThrow(/administrator/)
    expect(() => assertAllowed(win({ process: 'cmd' }), 'minimize')).not.toThrow()
  })
  it('reads shortcuts and knows the risky ones', () => {
    expect(parseKeys('Ctrl + Shift + T')).toEqual([0x11, 0x10, 0x54])
    expect(parseKeys('f5')).toEqual([0x74])
    for (const bad of ['win+r', 'ctrl', 'a+b', 'a+ctrl', '', 'ctrl+']) expect(() => parseKeys(bad)).toThrow()
    expect(['enter', 'ctrl+enter', 'delete', 'alt+f4'].every((k) => riskyKeys(parseKeys(k)))).toBe(true)
    expect(['ctrl+s', 'f4', 'alt+left'].some((k) => riskyKeys(parseKeys(k)))).toBe(false)
  })
  it('asks before buttons that send, spend or delete', () => {
    expect(['Send', 'Delete file', 'Buy now', "Don't save", 'Удалить', 'Надіслати', 'Оплатити'].every(riskyControl)).toBe(true)
    expect(['Settings', 'File', 'Bold', 'Файл'].some(riskyControl)).toBe(false)
  })
  it('treats everything short of success as a failure', () => {
    expect(readOutcome({ state: 'ok', items: 'Button: A' }, win()).items).toEqual(['Button: A'])
    expect(() => readOutcome({ state: 'ok', seen: false }, win())).toThrow(/nothing appeared/)
    expect(() => readOutcome({ state: 'several', items: ['Button: A', 'Button: A b'] }, win(), 'a')).toThrow(/Several/)
    for (const state of ['missing', 'disabled', 'gone', 'nofocus', 'interrupted', 'failed', '?']) expect(() => readOutcome({ state }, win(), 'x')).toThrow()
  })
})

it('clears everything he knows, and the copies he made himself', () => {
  const dir = folder()
  const data = new DataStore(dir)
  data.addMemory('Likes tea')
  data.addReminder('Pizza', Date.now() + 1000)
  data.addLines({ role: 'user', content: 'hi' })
  data.workflows.set([])
  mkdirSync(join(dir, 'backups'))
  for (const f of ['backups/before-restore-1.json', 'backups/mine.json', 'notes.json.corrupt-5', 'settings.json']) writeFileSync(join(dir, f), '{}')
  clearData(data, dir, { alerts: { clear() {} }, files: { clear() {} }, desk: new Desk() })
  const again = new DataStore(dir)
  expect([again.memories, again.reminders, again.conversation, again.notes, again.todos, again.agentRuns].every((l) => l.get().length === 0)).toBe(true)
  expect(again.workflows.get().map((w) => w.id)).toEqual(['morning', 'wind-down'])
  expect(['backups/before-restore-1.json', 'backups/mine.json', 'notes.json.corrupt-5', 'settings.json'].map((f) => existsSync(join(dir, f)))).toEqual([false, true, false, true])
})

describe('pressing buttons in other programs', () => {
  const ask = (text: string) => understand(text, { now: Date.now(), city: '', address: 'sir', waiting: false })
  it('understands clear requests without the AI', () => {
    expect(ask('Click the launch button in Prism Launcher')).toMatchObject({ tool: 'click', input: { control: 'launch', window: 'Prism Launcher' } })
    expect(ask('Press Launch in Prism Launcher')).toMatchObject({ tool: 'click', input: { control: 'Launch', window: 'Prism Launcher' } })
    expect(ask('press the launch button')).toMatchObject({ tool: 'click', input: { control: 'launch' } })
    expect(ask('press enter in Notepad')).toBeNull()
    expect(ask('open Prism Launcher')).toMatchObject({ tool: 'open_app' })
  })
  it('uses the window in front when none is named, and says what else could be clicked', () => {
    const w = (title: string, minimized = false) => ({ handle: '1', title, app: title, process: 'x', pid: 1, minimized, elevated: false })
    expect(frontWindow([w('Overlay'), w('Hidden', true), w('Prism Launcher')])?.title).toBe('Prism Launcher')
    expect(frontWindow([])).toBeNull()
    expect(() => readOutcome({ state: 'missing', items: ['Launch', 'Edit'] }, w('Prism Launcher'), 'Play')).toThrow(/Launch; Edit/)
    expect(riskyControl('Kill')).toBe(true)
    expect(riskyControl('Launch')).toBe(false)
  })
})
