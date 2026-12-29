import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { aloud } from '../src/main/agents'
import { lighten, type ChatMessage } from '../src/main/chat'
import { understand } from '../src/main/instant'
import { ToolBox } from '../src/main/toolbox'
import { safePath, SAVED, Workshop } from '../src/main/workshop'

const setup = () => {
  const root = mkdtempSync(join(tmpdir(), 'jarvis-shop-')), shop = new Workshop(join(root, 'projects')), work = { folder: '', files: [] as string[] }
  const box = new ToolBox(shop.tools(work), {} as any)
  return { root, shop, work, go: async (name: string, input: unknown) => JSON.parse(await box.run(name, JSON.stringify(input), new AbortController().signal)) }
}
describe('the folder for projects', () => {
  it('refuses every way out and every program', () => {
    for (const bad of ['../x.txt', 'a/../../x', 'C:/x.txt', 'C:\\x', '/etc/x', '\\\\pc\\x', 'a/..', 'con.txt', 'js/nul', 'x.exe', 'a.lnk', 'desktop.ini', '.old/x', 'x.txt.', 'a:b.txt', 'x.txt:hidden', '']) expect(safePath(bad), bad).toBeNull()
    expect(safePath('./js/game.js')).toBe('js/game.js'); expect(safePath('.gitignore')).toBe('.gitignore'); expect(safePath('гра/index.html')).toBe('гра/index.html')
  })
  it('builds real files, in parts too', async () => {
    const { root, shop, work, go } = setup()
    expect((await go('write_file', { path: 'a.txt', content: 'x' })).error).toMatch(/open_project/)
    await go('open_project', { name: 'Snake game!' })
    await go('write_file', { path: 'index.html', content: '<h1>' }); await go('write_file', { path: 'index.html', content: 'Hi</h1>', append: true })
    expect(readFileSync(join(root, 'projects/Snake game/index.html'), 'utf8')).toBe('<h1>Hi</h1>')
    expect((await go('write_file', { path: '../out.txt', content: 'x' })).error).toBeTruthy(); expect(existsSync(join(root, 'projects/out.txt'))).toBe(false)
    expect((await go('write_file', { path: 'index.html', content: SAVED })).error).toBeTruthy()
    expect(work).toEqual({ folder: 'Snake game', files: ['index.html'] })
    expect(shop.place('Snake game', true)).toMatch(/index\.html$/); expect(shop.place('..', false)).toBeNull(); expect(shop.place('', false)).toBeNull()
  })
  it('keeps the old version of a file from an earlier task', async () => {
    const { shop, go } = setup()
    await go('open_project', { name: 'A' }); await go('write_file', { path: 'a.txt', content: 'old' })
    const work = { folder: '', files: [] as string[] }, box = new ToolBox(shop.tools(work), {} as any), s = new AbortController().signal
    expect(JSON.parse(await box.run('open_project', '{"name":"A"}', s)).files).toEqual([{ path: 'a.txt', size: 3 }])
    await box.run('write_file', '{"path":"a.txt","content":"new"}', s)
    const { readdirSync } = await import('node:fs'); const old = join(shop.root, 'A/.old')
    expect(readFileSync(join(old, readdirSync(old)[0]!, 'a.txt'), 'utf8')).toBe('old')
  })
  it('does not follow a link out of the project', async () => {
    const { root, go } = setup(); await go('open_project', { name: 'A' }); mkdirSync(join(root, 'private'))
    symlinkSync(join(root, 'private'), join(root, 'projects/A/link'), 'junction')
    expect((await go('write_file', { path: 'link/x.txt', content: 'x' })).error).toMatch(/out of the project/); expect(existsSync(join(root, 'private/x.txt'))).toBe(false)
  })
})
it('sends written files to Groq only once, and repairs calls that were cut off', () => {
  const call = (args: string) => ({ id: '1', type: 'function', function: { name: 'write_file', arguments: args } })
  const m: ChatMessage[] = [{ role: 'assistant', content: '', native: [call(JSON.stringify({ path: 'a', content: 'x'.repeat(900) })), call('{"path":"b","cont')] }]
  m.push({ role: 'assistant', content: 'later' })
  lighten(m); expect((m[0] as any).native.map((c: any) => c.function.arguments)).toEqual([JSON.stringify({ path: 'a', content: SAVED }), '{}'])
})
it('says answers without code', () => {
  expect(aloud('I built a **game**.\n```js\nlet x = 1;\n```\nOpen index.html.')).toBe('I built a game. Open index.html.')
  expect(aloud('```js\nx\n```')).toMatch(/mostly code/); expect(aloud('A sentence. '.repeat(100)).length).toBeLessThan(760)
})
it('starts the agent by voice', () => {
  const s = { now: Date.now(), city: '', address: 'sir', waiting: false } as any
  for (const t of ['Build me a snake game', 'Create a website for my cat', 'Ask the coding agent to write a calculator']) expect(understand(t, s), t).toMatchObject({ tool: 'start_agent', input: { agent: 'coding' } })
  expect(understand('What did the agent say?', s)).toMatchObject({ special: 'agent-answer' }); expect(understand('Create a reminder', s)).not.toMatchObject({ tool: 'start_agent' })
})

it('refuses notes instead of code, and finds scripts that cannot start', async () => {
  const { shop, work, go } = setup(); await go('open_project', { name: 'A' })
  await go('write_file', { path: 'index.html', content: '<script>let a = 1</script>' + 'x'.repeat(900) })
  for (const content of ['<!-- placeholder -->', '// rest of the code', '<b>tiny</b>']) expect((await go('write_file', { path: 'index.html', content })).error, content).toMatch(/Nothing was saved/)
  expect((await go('write_file', { path: 'index.html', content: '<b>tiny</b>' })).saved).toBe('index.html')
  await go('write_file', { path: 'a.js', content: 'let x = ' }); await go('write_file', { path: 'm.js', content: 'import a from "b"' })
  expect(shop.mistakes(work)).toEqual([expect.stringContaining('a.js: ')])
})
