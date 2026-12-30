import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import models from '../config/models.json'
import { checkAi, converse, withoutThoughts, type ChatMessage } from '../src/main/chat'
import { spokenError } from '../src/main/errors'
import { limits, mayHelp, pickAi, readyAt } from '../src/main/limits'
import { searcher } from '../src/main/search'
import { ToolBox } from '../src/main/toolbox'
import { inspect } from '../src/main/vision'

let server: Server, seen: { url: string; body: any }[] = [], refuse: (model: string) => [number, string] | null = () => null, words = ['Good ', 'evening.']
beforeAll(async () => {
  server = createServer((q, r) => {
    let raw = ''
    q.on('data', (d) => { raw += d }).on('end', () => {
      const body = raw ? JSON.parse(raw) : {}
      seen.push({ url: q.url!, body })
      const no = refuse(body.model)
      if (no) { r.writeHead(no[0], { 'content-type': 'application/json' }); r.end(no[1]); return }
      r.end(body.stream ? words.map((content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`).join('') + 'data: [DONE]\n\n' : JSON.stringify({ choices: [{ message: { content: 'A cat.' } }] }))
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  process.env.JARVIS_TEST_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => { server.close(); delete process.env.JARVIS_TEST_API_URL })
beforeEach(() => { seen = []; refuse = () => null; words = ['Good ', 'evening.']; limits.forget() })

const signal = new AbortController().signal
const ask = async (ai: 'nvidia' | 'openrouter') => {
  let said = ''
  await converse(ai, { key: 'K', system: { stable: 'S', situation: 'N' }, messages: [{ role: 'user', content: 'Hello' }] as ChatMessage[], signal }, new ToolBox([], {} as never), 3, (t) => { said += t }, () => {})
  return said
}
const has = (...names: string[]) => (ai: string) => names.includes(ai)

for (const ai of ['nvidia', 'openrouter'] as const) {
  const { model, others } = models.chat[ai]
  it(`${ai}: goes on with the next model when one is down, missing or full`, async () => {
    for (const no of [[503, '{}'], [404, '{}'], [400, '{}'], [429, '{}']] as [number, string][]) {
      limits.forget(); seen = []
      refuse = (m) => m === model ? no : null
      expect(await ask(ai)).toBe('Good evening.')
      expect(seen.map((s) => s.body.model)).toEqual([model, others[0]])
      // The next question does not lose time on the model that failed.
      seen = []; await ask(ai); expect(seen.map((s) => s.body.model)).toEqual([others[0]])
    }
  })
  it(`${ai}: hands over to another AI when every model is down`, async () => {
    refuse = () => [503, '{}']
    await expect(ask(ai)).rejects.toMatchObject({ kind: 'server' })
    expect(seen).toHaveLength(3)
    expect(pickAi(ai, 'free', has(ai, 'groq'))).toBe('groq')
  })
  it(`${ai}: a wrong key is reported at once`, async () => {
    refuse = () => [401, '{}']
    await expect(ask(ai)).rejects.toMatchObject({ kind: 'auth' }); expect(seen).toHaveLength(1)
    await expect(checkAi(ai, 'K')).rejects.toMatchObject({ kind: 'auth' })
  })
  it(`${ai}: looks at pictures with a model that can see`, async () => {
    expect(await inspect(ai, 'K', [Buffer.from('x')], 'What is it?', signal)).toBe('A cat.')
    expect(seen[0]!.body.model).toBe(models.look[ai])
  })
}
it('waits for the next day when the free questions of OpenRouter are used up', async () => {
  refuse = () => [429, '{"error":{"message":"Rate limit exceeded: free-models-per-day"}}']
  await expect(ask('openrouter')).rejects.toMatchObject({ kind: 'rate' })
  expect(Math.abs(readyAt('openrouter') - (Math.floor(Date.now() / 86_400_000) + 1) * 86_400_000)).toBeLessThan(3000)
})
it('says so when OpenRouter needs a permission', async () => {
  refuse = () => [404, '{"error":{"message":"No endpoints found matching your data policy"}}']
  const error = await ask('openrouter').catch((e) => e)
  expect(spokenError(error, 'sir').message).toMatch(/permission.*Privacy/)
})
it('asks NVIDIA first when a free AI has to help', () => {
  for (const m of [models.chat.groq.model, ...models.chat.groq.others]) limits.rest(m, Date.now() + 60_000)
  expect(pickAi('groq', 'free', has('groq', 'gemini', 'openrouter', 'nvidia'))).toBe('nvidia')
  expect(mayHelp('groq', 'free', has('groq', 'claude'))).toBe(false); expect(mayHelp('groq', 'all', has('claude'))).toBe(true); expect(mayHelp('groq', 'off', has('nvidia'))).toBe(false)
})
it('checks the NVIDIA key even while its models rest', async () => {
  const { model, others } = models.chat.nvidia
  for (const m of [model, ...others]) limits.rest(m, Date.now() + 60_000)
  refuse = (m) => m === model ? [503, '{}'] : null
  await checkAi('nvidia', 'K'); expect(seen).toHaveLength(2)
  refuse = () => [401, '{}']; await expect(checkAi('nvidia', 'K')).rejects.toMatchObject({ kind: 'auth' })
})
it('searches with another AI', () => {
  expect(searcher('nvidia', has('nvidia', 'gemini'))).toBe('gemini'); expect(searcher('claude', has('claude'))).toBe('claude'); expect(searcher('openrouter', has('openrouter'))).toBe('groq')
})
it('leaves out written thoughts', () => {
  const run = (...parts: string[]) => { const t = withoutThoughts(); return parts.map((p) => t.push(p)).join('') + t.end() }
  expect(run('<th', 'ink>secret', '</thi', 'nk>\n\nHi', ' there')).toBe('Hi there'); expect(run('Hi', ' <think>')).toBe('Hi <think>'); expect(run('<')).toBe('<'); expect(run('<think>never ends')).toBe('')
})
