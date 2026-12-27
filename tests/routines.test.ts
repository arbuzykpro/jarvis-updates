import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { describe, expect, it, vi } from 'vitest'
import { applyChange } from '../src/main/changes'
import { Assistant } from '../src/main/assistant'
import { DataStore } from '../src/main/data'
import { understand } from '../src/main/instant'
import { defineTool, NeedsConfirmation, ToolBox } from '../src/main/toolbox'
import { allTools } from '../src/main/tools'
import { findRoutine, splitSteps } from '../src/shared/routine'
import { defaultSettings, type AppEvent } from '../src/shared/types'

const ask = (text: string) => understand(text, { now: Date.now(), city: '', address: 'sir', waiting: false }) as any
const store = () => new DataStore(mkdtempSync(join(tmpdir(), 'jarvis-')))
const agents = { start: () => null, stop: () => {} }

describe('routines', () => {
  it('understands how one is made', () => {
    expect(ask('When I say good night, add a glass of water to my tasks and start focus mode')).toMatchObject({ tool: 'save_routine', input: { name: 'Good night', say: ['good night'], steps: ['add a glass of water to my tasks', 'start focus mode'] } })
    expect(ask('whenever I say "movie time", set the volume to 60, then minimise everything')).toMatchObject({ input: { say: ['movie time'], steps: ['set the volume to 60', 'minimise everything'] } })
    expect(ask('When I say yes, shut down the computer')?.tool).not.toBe('save_routine')
    expect(ask('When I say good night, what do you do')?.tool).not.toBe('save_routine')
  })
  it('keeps "and" inside a step', () => expect(splitSteps('remind me to buy milk and eggs', () => false)).toEqual(['remind me to buy milk and eggs']))
  it('starts by phrase or by name, and by nothing else', () => {
    const all = [{ id: 'a', name: 'Wind down', steps: ['x'], say: ['Good night!'] }]
    for (const t of ['good night', 'Good night, Jarvis.', 'Hey Jarvis, good night', 'run wind down', 'start my wind down routine', 'Run the workflow Wind down']) expect(findRoutine(t, all)?.id, t).toBe('a')
    for (const t of ['good night moon', 'wind down', 'run', 'start chrome']) expect(findRoutine(t, all), t).toBeNull()
  })
  const setup = (key: string | null = null) => {
    const data = store(), events: AppEvent[] = []
    const host = { focus: () => 'Focus starts now.', copy: () => {}, see: async () => 'x', map: () => {}, scale: () => {} }
    const close = defineTool({ name: 'close_app', description: '', input: z.object({ name: z.string(), force: z.boolean().optional() }), run: async ({ name }) => new NeedsConfirmation(`Close ${name}`, async () => ({ said: 'Closed.' })) })
    const tools = new ToolBox(allTools.map((t) => (t.name === 'close_app' ? close : t)), { data, openExternal: async () => {}, host })
    const assistant = new Assistant({ data, tools, keys: { get: () => key, has: () => !!key }, settings: () => defaultSettings, personality: () => '', emit: (e) => events.push(e), line: async () => 'Your briefing.', map: () => 'Here is the map.' })
    return { data, assistant, said: () => events.flatMap((e) => (e.type === 'sentence' ? [e.text] : [])).join(' ') }
  }
  it('runs every step without a key', async () => {
    const { data, assistant, said } = setup()
    await assistant.text('When I say good night, add water to my tasks and brief me')
    expect(said()).toMatch(/When you say "good night"/)
    await assistant.text('Good night, Jarvis')
    expect(data.todos.get().map((t) => t.text)).toEqual(['Water'])
    expect(said()).toMatch(/Added: water\. Your briefing\./)
  })
  it('says which steps need the AI, and does the others', async () => {
    const { data, assistant, said } = setup()
    data.workflows.set([{ id: 'a', name: 'Test', say: ['go go go'], steps: ['add milk to my tasks', 'write me a poem about rain'] }])
    await assistant.text('go go go')
    expect(data.todos.get()).toHaveLength(1)
    expect(said()).toMatch(/need an AI key: write me a poem/)
  })
  it('still asks before something serious, and at most once', async () => {
    const { data, assistant, said } = setup()
    data.workflows.set([{ id: 'a', name: 'Test', say: ['tidy up now'], steps: ['close Word', 'close Excel', 'add milk to my tasks'] }])
    await assistant.text('tidy up now')
    expect(said()).toMatch(/left out "Close Word".* Close Excel\? Please say yes or no\.$/)
    await assistant.text('no')
    expect(said()).toMatch(/leave it/)
  })
  it('replaces one of the same name, and refuses a phrase with a meaning of its own', () => {
    const data = store(), set = vi.fn()
    expect(applyChange({ do: 'workflow.save', name: 'A', say: ['yes'], steps: ['x'] }, data, agents as any, set)).toMatch(/Choose another/)
    expect(applyChange({ do: 'workflow.save', name: 'A', say: ['hello there'], steps: ['x'] }, data, agents as any, set)).toBeNull()
    expect(data.workflows.get().at(-1)).toMatchObject({ name: 'A', say: ['hello there'] })
  })
})

describe('suggested memories', () => {
  it('are kept only after a yes', () => {
    const data = store()
    expect(data.suggest('Has a sister called Ann')).toBe(true)
    expect(data.memories.get()).toHaveLength(0)
    data.decide(data.suggestions.get()[0]!.id, true)
    expect(data.memories.get().map((m) => m.text)).toEqual(['Has a sister called Ann'])
    expect(data.suggestions.get()).toHaveLength(0)
  })
  it('never come twice, and never hold secrets', () => {
    const data = store()
    expect(data.suggest('Likes green tea')).toBe(true)
    data.decide(data.suggestions.get()[0]!.id, false)
    expect(data.suggest('The user likes green tea')).toBe(false)
    for (const t of ['My password is hunter2', 'Card number 4111 1111 1111 1111', 'The PIN is 1234', 'Phone 0671234567']) expect(data.suggest(t), t).toBe(false)
  })
  it('can take the place of an old one', () => {
    const data = store()
    data.addMemory('Lives in Oslo')
    expect(data.suggest('Lives in Bergen now', 'lives in oslo')).toBe(true)
    data.decide(data.suggestions.get()[0]!.id, true)
    expect(data.memories.get().map((m) => m.text)).toEqual(['Lives in Bergen now'])
  })
})
