import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { converse, inTurn, patience, type ChatMessage } from '../src/main/chat'
import { AppError } from '../src/main/errors'
import { allTools } from '../src/main/tools'
import { ToolBox } from '../src/main/toolbox'
import { MORE, Slim } from '../src/shared/slim'

const specs = () => new ToolBox(allTools, {} as never).specs()
const names = (text: string) => new Slim(specs(), text).tools.map((t) => t.name)
beforeEach(() => patience.forget())
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it('sends only a small part of the tools, and names all the others', () => {
  const all = specs()
  for (const text of ['hello', 'why is the sky blue', 'show me where Napoleon went', 'close Discord and pause the music']) {
    const slim = new Slim(all, text)
    expect(JSON.stringify(slim.tools).length, text).toBeLessThan(JSON.stringify(all).length / 2)
    for (const t of all) expect(JSON.stringify(slim.tools)).toContain(t.name)
  }
})
it.each([['Show me where Napoleon went', 'show_map'], ['press the Launch button', 'click'], ['make it louder, the volume is low', 'volume'], ['видали завдання', 'delete_todo'], ['Schließ das Fenster', 'window'], ['léeme las noticias', 'news'], ['why is my PC so slow', 'top_programs'], ['change your colour', 'theme']])('"%s" takes %s along', (text, tool) => expect(names(text)).toContain(tool))
it('fetches a tool nobody expected', () => {
  const slim = new Slim(specs(), 'hello')
  expect(slim.tools.map((t) => t.name)).not.toContain('news')
  expect(slim.unlock('{"names":["news"]}')).toContain('news')
  expect(slim.tools.map((t) => t.name)).toContain('news')
  expect(slim.unlock('{"names":["hack"]}')).toContain('no such tool')
  expect(new Slim(specs().slice(0, 3), 'x').tools.map((t) => t.name)).not.toContain(MORE)
})
it('leaves out instructions for tools that stay behind', () => {
  const stable = 'P\n\n## Tools\n\nA\n\n## The map\n\nM\n\n## About yourself\n\nB'
  expect(new Slim(specs(), 'hello').instructions(stable)).toBe('P\n\n## Tools\n\nA\n\n## About yourself\n\nB')
  expect(new Slim(specs(), 'where is Kyiv').instructions(stable)).toBe(stable)
})

const reply = (delta: object) => new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`)
const limit = (seconds: number) => new Response('{}', { status: 429, headers: { 'retry-after': String(seconds) } })
const talk = async (messages: ChatMessage[] = [{ role: 'user', content: 'hello' }]) => { let said = ''; await converse('groq', { key: 'K', system: { stable: 'S', situation: 'N' }, messages, signal: new AbortController().signal }, new ToolBox(allTools, {} as never), 4, (t) => { said += t }, () => {}); return said }

it('another Groq model takes over at the limit, and the tired one is left alone', async () => {
  const asked: { model: string; reasoning_effort: string }[] = []
  vi.stubGlobal('fetch', async (_: string, i: { body: string }) => { const b = JSON.parse(i.body); asked.push(b); return b.model === 'openai/gpt-oss-120b' ? limit(30) : reply({ content: 'Hi.' }) })
  expect(await talk()).toBe('Hi.'); expect(await talk()).toBe('Hi.')
  expect(asked.map((a) => a.model)).toEqual(['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'openai/gpt-oss-20b'])
})
it('waits by himself when all have reached it, and gives up only when it takes long', async () => {
  vi.useFakeTimers()
  const told: string[] = []; const before = patience.tell; patience.tell = (s, n) => told.push(`${s} ${n}`)
  let n = 0
  const going = inTurn('Groq', ['a', 'b'], new AbortController().signal, async (m) => { if (n++ < 2) throw new AppError('rate', 'Groq', '', m === 'a' ? 20 : 12); return m })
  await vi.advanceTimersByTimeAsync(13_000)
  expect(await going).toBe('b'); expect(told).toEqual(['Groq 12'])
  await expect(inTurn('Groq', ['c'], new AbortController().signal, async () => { throw new AppError('rate', 'Groq', '', 600) })).rejects.toMatchObject({ kind: 'rate', retryAfter: 600 })
  patience.tell = before
})
it('fetches tools during an answer, and long talks are shortened', async () => {
  const bodies: any[] = []
  vi.stubGlobal('fetch', async (_: string, i: { body: string }) => {
    bodies.push(JSON.parse(i.body))
    return bodies.length === 1 ? reply({ tool_calls: [{ index: 0, id: 'x', function: { name: MORE, arguments: '{"names":["news"]}' } }] }) : reply({ content: 'Done.' })
  })
  expect(await talk([...Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(800) }) as ChatMessage), { role: 'user', content: 'hello' }])).toBe('Done.')
  expect(bodies[1].tools.map((t: any) => t.function.name)).toContain('news')
  expect(bodies[1].messages.at(-1).content).toContain('news')
  expect(JSON.stringify(bodies[0].messages).length).toBeLessThan(3500)
})
