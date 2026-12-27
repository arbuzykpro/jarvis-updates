import { beforeEach, expect, it, vi } from 'vitest'

const windows = [{ handle: '1', title: 'Notes', app: 'Notes', process: 'notes', pid: 1, minimized: false, elevated: false }]
let answers: object[] = []
let calls: Record<string, string>[] = []
vi.mock('../src/main/os', async (real) => ({
  ...await real<typeof import('../src/main/os')>(), isWindows: true,
  powershell: async (_script: string, env: Record<string, string> = {}) => { if (!env.JARVIS_DO) return JSON.stringify(windows); calls.push(env); return JSON.stringify(answers.shift()) }
}))
const { default: click } = await import('../src/main/tools/click')
const { listWindows, riskyControl } = await import('../src/main/desktop')
const { NeedsConfirmation } = await import('../src/main/toolbox')
const run = (control: string) => click.run({ window: 'Notes', control }, {} as never)
beforeEach(() => { answers = []; calls = [] })

it('asks by the name on the button, not by what was said', async () => {
  expect((await listWindows())[0]!.title).toBe('Notes')
  answers = [{ state: 'ask', name: 'Delete all' }, { state: 'ok', name: 'Delete all' }]
  const result = await run('all')
  expect(result).toBeInstanceOf(NeedsConfirmation)
  const question = result as InstanceType<typeof NeedsConfirmation>
  expect(question.summary).toBe('Click "Delete all" in Notes')
  expect(calls).toHaveLength(1)
  expect(calls[0]!.JARVIS_APPROVED).toBe('')
  expect(new RegExp(calls[0]!.JARVIS_RISKY!, 'i').test('Delete all')).toBe(true)
  expect(await question.execute()).toEqual({ said: 'I clicked Delete all in Notes.' })
  expect(calls[1]).toMatchObject({ JARVIS_CONTROL: 'all', JARVIS_APPROVED: 'Delete all' })
})
it('clicks harmless buttons at once', async () => {
  answers = [{ state: 'ok', name: 'Bold' }]
  expect(await run('bold')).toEqual({ said: 'I clicked Bold in Notes.' })
  expect(riskyControl('Bold')).toBe(false)
})
it('does nothing when the button became another one after the yes', async () => {
  answers = [{ state: 'ask', name: 'Send' }, { state: 'changed', name: 'Send all' }]
  await expect((await run('send') as InstanceType<typeof NeedsConfirmation>).execute()).rejects.toThrow(/did not click/)
})
