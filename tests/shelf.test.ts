import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { Shelf } from '../src/main/shelf'
import { Workshop } from '../src/main/workshop'

const root = mkdtempSync(join(tmpdir(), 'jarvis-shelf-')), shop = new Workshop(root), off = new Set<string>(), connect = vi.fn(async () => 'It did not accept the key.' as string | null)
mkdirSync(join(root, 'Snake', '.old'), { recursive: true }); mkdirSync(join(root, 'Other'))
for (const [f, t] of [['Snake/index.html', '<h1>Snake</h1>'], ['Snake/game.js', 'x'], ['Snake/.old/index.html', 'old'], ['Snake/run.exe', 'x'], ['Other/index.html', 'other'], ['secret.txt', 's']]) writeFileSync(join(root, f!), t!)
const gone: string[] = []
const shelf = new Shelf({ enabled: (t) => !off.has(t), all: () => ({ projects: shop.gallery() }) as never, cover: () => null, folder: (n) => shop.place(n, false), page: (n) => shop.place(n, true), undo: () => null, remove: async (n) => { gone.push(n); return n === 'Busy' ? 'The agent is still working on that project.' : null }, build: (a, t) => `${a}: ${t}`, files: async () => [], file: async () => 'sent', saveRule: () => null, deleteRule: () => {}, doctor: async () => [], connect, disconnect: () => {}, tryApp: async () => 'ok' })
const server = http.createServer((q, r) => shelf.serve(q, r)); let at = ''
beforeAll(async () => { await new Promise<void>((d) => server.listen(0, '127.0.0.1', d)); at = `http://127.0.0.1:${(server.address() as { port: number }).port}` }); afterAll(() => server.close())
const raw = (path: string) => new Promise<number>((done) => { http.get(`${at}`, { path }, (r) => { r.resume(); done(r.statusCode!) }) })

it('opens one project for the iPhone, and nothing around it', async () => {
  const { path } = await shelf.handle({ do: 'play', name: 'Snake' }) as { path: string }, base = path.slice(0, path.lastIndexOf('/'))
  const r = await fetch(at + path); expect(await r.text()).toBe('<h1>Snake</h1>'); expect(r.headers.get('content-security-policy')).toMatch(/connect-src 'self'/); expect(await raw(`${base}/game.js`)).toBe(200)
  for (const bad of [`${base}/.old/index.html`, `${base}/run.exe`, `${base}/../../secret.txt`, `${base}/%2e%2e/secret.txt`, `${base}/..%2fsecret.txt`, `${base}/..%5cOther%5cindex.html`, `${base}/`, '/play/wrong/index.html', '/play', '/play/%/x']) expect(await raw(bad), bad).toBe(404)
  shelf.close(); expect(await raw(path)).toBe(404)
})
it('deletes one project, and says why when it cannot', async () => {
  expect(await shelf.handle({ do: 'delete', name: 'Other' })).toEqual({ ok: true }); expect(gone).toEqual(['Other']); await expect(shelf.handle({ do: 'delete', name: 'Busy' })).rejects.toThrow(/still working/)
  expect(shop.called('snake')).toBe('Snake'); expect(shop.called('../Snake')).toBeNull(); expect(shop.called('Sna')).toBeNull()
})
it('respects what is switched off, and checks every request', async () => {
  expect(await shelf.handle({ do: 'build', agent: 'coding', task: 'a game' })).toEqual({ said: 'coding: a game' }); off.add('start_agent').add('find_files')
  await expect(shelf.handle({ do: 'build', agent: 'coding', task: 'x' })).rejects.toThrow(/switched off/); await expect(shelf.handle({ do: 'files', query: { words: 'a' } })).rejects.toThrow(/switched off/)
  await expect(shelf.handle({ do: 'play', name: '../x' })).rejects.toThrow(); await expect(shelf.handle({ do: 'format' })).rejects.toThrow(); await expect(shelf.handle({ do: 'connect', id: 'todoist', fields: { token: 'x' } })).rejects.toThrow(/did not accept/)
})
