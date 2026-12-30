import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { defaultSettings } from '../src/shared/types'
import { Agents } from '../src/main/agents'
import { DataStore } from '../src/main/data'
import { invented, learn } from '../src/main/facts'
import { limits } from '../src/main/limits'
import { allTools } from '../src/main/tools'
import { Workshop } from '../src/main/workshop'

const page = (body: string) => { const f = join(mkdtempSync(join(tmpdir(), 'facts-')), 'index.html'); writeFileSync(f, body); return [f] }
const none = new Set<string>()
describe('invented facts', () => {
  it('notices shop pages nobody has found', () => {
    expect(invented(page('<td>1200</td><a href="https://rozetka.com.ua/corsair_ddr5_8gb">x</a>'), none)[0]).toMatch(/corsair_ddr5_8gb.*web_search/)
    const known = new Set<string>(); learn(known, '{"url":"https://www.rozetka.com.ua/real/p1/?a=1"}')
    expect(invented(page('<a href="https://rozetka.com.ua/real/p1">1200 грн</a>'), known)).toEqual([])
    expect(invented(page('<a href="https://rozetka.com.ua/real/p2">1200 грн</a>'), known)).toHaveLength(1)
  })
  it('notices prices in real shops that nobody has looked up', () => {
    expect(invented(page('<th>Ціна (грн)</th><td>1200</td><a href="https://prom.ua/">Prom</a>'), none)).toHaveLength(1)
    expect(invented(page('<a href="https://prom.ua/">Prom</a>'), none)).toEqual([])
  })
  it('leaves games and technical addresses alone', () => {
    expect(invented(page('<svg xmlns="http://www.w3.org/2000/svg"></svg><p>Sword: 50 €</p><script>const t = `${1}`</script>'), none)).toEqual([])
    expect(invented(page('<link href="https://fonts.googleapis.com/css2?family=A">'), none)).toEqual([])
  })
})

let server: Server, replies: object[] = [], asked: string[] = []
beforeAll(async () => {
  server = createServer((q, r) => { let raw = ''; q.on('data', (d) => { raw += d }).on('end', () => {
    asked.push(raw)
    const next = replies.shift() ?? { content: 'Done.' }
    if (next === LIMIT) { r.writeHead(401); r.end('{}'); return }
    r.end(`data: ${JSON.stringify({ choices: [{ delta: next }] })}\n\ndata: [DONE]\n\n`)
  }) })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  process.env.JARVIS_TEST_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => { server.close(); delete process.env.JARVIS_TEST_API_URL })
beforeEach(() => { asked = []; limits.forget() })
const LIMIT = {}
const call = (name: string, input: object) => ({ tool_calls: [{ index: 0, id: 'c' + Math.random(), type: 'function', function: { name, arguments: JSON.stringify(input) } }] })
const html = (link: string) => `<!doctype html><title>RAM</title><a href="${link}">Corsair 1200 грн</a>`
const FAKE = 'https://rozetka.com.ua/corsair_ddr5_8gb', REAL = 'https://rozetka.com.ua/ua/ram/p4242/'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'facts-')), data = new DataStore(mkdtempSync(join(tmpdir(), 'jarvis-'))), workshop = new Workshop(root)
  const context = { data, openExternal: async () => {}, host: { search: async () => ({ answer: 'Corsair costs 5400 UAH', sources: [{ title: 'RAM', url: REAL }] }) } } as never
  const run = (id: string, task: string) => new Promise<{ status: string; result: string; steps: string[] }>((finished) => {
    expect(new Agents({ data, workshop, keys: { has: () => true, get: () => 'K' } as never, settings: () => ({ ...defaultSettings, ai: 'nvidia', spare: 'off' }), tools: allTools, context, finished: finished as never }).start(id, task)).toBeNull()
  })
  return { data, run }
}
describe('the Coding Agent', () => {
  it('has to look up what it has invented', async () => {
    const { run, data } = setup()
    replies = [call('open_project', { name: 'RAM' }), call('write_file', { path: 'index.html', content: html(FAKE) }), { content: 'Built.' },
      call('web_search', { query: 'ddr5 sodimm kyiv' }), call('open_project', { name: 'RAM' }), call('write_file', { path: 'index.html', content: html(REAL) }), { content: 'Now with real prices.' }]
    const done = await run('coding', 'Find cheap laptop RAM in Kyiv')
    expect(done.result).toBe('Now with real prices.'); expect(done.steps).toContain('fix'); expect(asked[3]).toMatch(/invented.*corsair_ddr5_8gb/)
    // Another colour later must not make the real address suspicious.
    replies = [call('open_project', { name: 'RAM' }), call('write_file', { path: 'index.html', content: html(REAL) + '<style>body{background:#00f}</style>' }), { content: 'It is blue.' }]
    expect((await run('coding', 'Make it blue')).result).toBe('It is blue.'); expect(data.agentRuns.get()).toHaveLength(2)
  })
  it('warns when invented facts remain', async () => {
    const { run } = setup(), again = [call('open_project', { name: 'RAM' }), call('write_file', { path: 'index.html', content: html(FAKE) }), { content: 'Built.' }]
    replies = Array.from({ length: 6 }, () => again).flat()
    expect((await run('coding', 'Find cheap laptop RAM')).result).toMatch(/^Careful: I could not confirm/)
  })
  it('goes on with the research after the team was interrupted', async () => {
    const { run, data } = setup()
    replies = [call('web_search', { query: 'ram' }), { content: `Corsair 5400 UAH at ${REAL}` }, call('open_project', { name: 'RAM' }), call('write_file', { path: 'index.html', content: 'x' }), LIMIT]
    await run('team', 'Find cheap laptop RAM'); expect(data.agentRuns.get()[0]).toMatchObject({ ok: false, folder: 'RAM' })
    asked = []; replies = [call('open_project', { name: 'RAM' }), call('write_file', { path: 'index.html', content: html(REAL) }), { content: 'Finished.' }]
    expect((await run('coding', 'Continue from where you stopped')).result).toBe('Finished.'); expect(asked[0]).toMatch(/Corsair 5400 UAH/)
  })
})
