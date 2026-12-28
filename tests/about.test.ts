import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { claudeRequest, lookUpSelf, readChangelog, readGuide, RELEASES, sayRelease, VERSION } from '../src/shared/about'
import { understand } from '../src/main/instant'
import { ToolBox } from '../src/main/toolbox'
import { allTools } from '../src/main/tools'

const say = (text: string) => understand(text, { now: Date.now(), city: '', address: 'sir', waiting: false }) as any

describe('what he knows about himself', () => {
  it('has a changelog whose newest entry is the version being built', () => {
    expect(VERSION).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version)
    expect(RELEASES.every((r) => r.changes.length > 0)).toBe(true)
    // Every heading was understood, and they are in order.
    expect(RELEASES).toHaveLength(readFileSync('CHANGELOG.md', 'utf8').match(/^## /gm)!.length)
    const order = RELEASES.map((r) => r.version.split('.').reduce((n, p) => n * 1000 + Number(p), 0))
    expect(order).toEqual(order.toSorted((a, b) => b - a))
  })
  it('reads both files with Windows line endings too', () => {
    expect(readChangelog('# C\r\n\r\n## 2.0.0 (2027-01-01)\r\n\r\n- One.\r\n- Two.\r\n')).toEqual([{ version: '2.0.0', date: '2027-01-01', changes: ['One.', 'Two.'] }])
    expect(readGuide('# J\r\n\r\n## Tabs\r\n\r\n| A | B |\r\n| --- | --- |\r\n| Map | `M` |\r\n')).toEqual([{ heading: 'Tabs', text: 'A: B' }, { heading: 'Tabs', text: 'Map: M' }])
  })
  it.each([
    ['How do I pair my iPhone?', /Pair iPhone/], ['how do I use my phone as a remote', /touchpad/], ['Where do I put my API keys?', /Save and test/],
    ['How do habits work?', /Track a habit/], ['How do I talk to you or interrupt you?', /Shift\+J/], ['how do I search', /Ctrl\/Cmd\+F/], ['How do I make a backup?', /backup/i],
    ['Who has your source code and how do I get something fixed?', /Claude has the code/], ['How do I use the interpreter?', /Interpret between/],
    ['how do I change the theme', /ten colour themes/], ['how do I update you', /Check for updates/], ['how do I get a file onto my phone', /Send a file to my iPhone/], ['how do I turn off the wake word', /Hey Jarvis/]
  ])('finds the answer to "%s"', (question, answer) => expect(lookUpSelf(question).guide.join('\n')).toMatch(answer))
  it('finds a version by its number or by what changed', () => {
    expect(lookUpSelf('what changed in 1.7').changelog.map((r) => r.version)).toEqual(['1.7.0'])
    expect(lookUpSelf('when did the interpreter come').changelog.map((r) => r.version)).toContain('1.8.0')
    expect(lookUpSelf('changelog').changelog[0]!.version).toBe(VERSION)
    expect(sayRelease('9.9')).toBe('')
  })
  it('answers without a key, and leaves other questions alone', () => {
    expect(say('what version are you').line).toContain(VERSION)
    for (const q of ["what's new in this version", 'what changed in the last update', 'read me the changelog', 'changelog', "what's new in jarvis"]) expect(say(q)?.line, q).toContain(VERSION)
    expect(say('what changed in 1.8.1').line).toContain('Clear data')
    expect(say('ask Claude to add a dark red theme')).toMatchObject({ tool: 'ask_claude', input: { request: 'Add a dark red theme' } })
    for (const q of ["what's new", "what's new in Warsaw", 'what changed in Python 3.12', 'ask claude']) expect(JSON.stringify(say(q)) ?? '', q).not.toMatch(/version|ask_claude/)
  })
  it('hands a complete request to Claude, and says that it is not sent', async () => {
    let copied = ''
    const host = { copy: (t: string) => { copied = t }, repository: () => 'someone/jarvis-updates' }
    const box = new ToolBox(allTools, { data: {} as never, openExternal: async () => {}, host: host as never })
    expect(claudeRequest('Fix the map', '')).not.toContain('repository')
    // Without waiting for the Claude app, which must not open during a test.
    expect(box.all().map((t) => t.name)).toEqual(expect.arrayContaining(['about_jarvis', 'ask_claude']))
    host.copy(claudeRequest('Fix the map', host.repository()))
    expect(copied).toMatch(/version \d[\s\S]*someone\/jarvis-updates[\s\S]*Fix the map[\s\S]*Ask me before you upload/)
    const told = JSON.parse(await box.run('about_jarvis', '{"question":"how do I pair my iPhone"}', new AbortController().signal))
    expect(told.guide.length).toBeGreaterThan(0)
  })
})
