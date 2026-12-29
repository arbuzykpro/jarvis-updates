import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Eye, LEVELS, Lookout, Pace, LOOKOUT_MS, PHONE_MS, WATCH_MS, type Camera } from '../src/main/eye'
import { understand } from '../src/main/instant'
import { toEnglish } from '../src/shared/speech'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

function setup() {
  const log: string[] = []
  let give: (jpeg: Buffer) => void = () => {}
  const camera: Camera = { start: (v, f) => { log.push(`start ${v.fps}`); give = f }, view: (v) => log.push(`view ${v.fps}`), stop: () => log.push('stop') }
  const states: string[] = []
  const eye = new Eye(camera, (s) => states.push(`${s.jarvis ? 'jarvis' : ''}${s.phone ? 'phone' : ''}${s.until ?? ''}` || 'nobody'))
  return { eye, log, states, frame: (text: string) => give(Buffer.from(text)) }
}

test('watches for a while after the last question, then stops the film', () => {
  const { eye, log, states } = setup()
  expect(eye.watch()).toBe(true)
  vi.advanceTimersByTime(WATCH_MS - 1000)
  expect(eye.watch()).toBe(false)
  vi.advanceTimersByTime(WATCH_MS - 1000)
  expect(eye.state.jarvis).toBe(true)
  vi.advanceTimersByTime(1000)
  expect(eye.state.jarvis).toBe(false)
  expect(log).toEqual(['start 1', 'stop'])
  expect(states).toEqual(['jarvis', 'nobody'])
})
test('goes on while he waits for something', () => {
  const { eye } = setup()
  eye.watch('the download is finished')
  vi.advanceTimersByTime(WATCH_MS * 3)
  expect(eye.state).toEqual({ jarvis: true, phone: false, until: 'the download is finished' })
})
test('remembers the seconds before, and forgets everything when it ends', () => {
  const { eye, frame } = setup()
  eye.watch()
  for (let i = 0; i < 20; i++) { frame(`second ${i}`); vi.advanceTimersByTime(1000) }
  expect(eye.earlier().map(String)).toEqual(['second 5', 'second 17'])
  eye.unwatch()
  expect(eye.earlier()).toEqual([])
  expect(eye.latest).toBeNull()
})
test('the phone gets each new picture once, and waits when nothing changes', async () => {
  const { eye, frame, log } = setup()
  await expect(eye.next(0)).rejects.toThrow('stopped on the computer')
  eye.show(false)
  const first = eye.next(0)
  frame('a')
  const a = await first
  expect(a!.jpeg.toString()).toBe('a')
  const second = eye.next(a!.seq)
  frame('a')
  await vi.advanceTimersByTimeAsync(2500)
  expect(await second).toBeNull()
  // JARVIS looking as well must not slow the phone down.
  eye.watch(); eye.unwatch()
  expect(log).toEqual(['start 30'])
  await vi.advanceTimersByTimeAsync(PHONE_MS)
  expect(eye.state.phone).toBe(false)
  expect(log).toEqual(['start 30', 'stop'])
})
test('after Stop on the computer the phone cannot go on by itself', async () => {
  const { eye } = setup()
  eye.show(false)
  const waiting = eye.next(0)
  const refused = expect(waiting).rejects.toThrow('stopped on the computer')
  eye.stop()
  await refused
  await expect(eye.next(0)).rejects.toThrow('stopped on the computer')
})
test('tells once when it has happened, and asks only when the screen has changed', async () => {
  let seq = 1
  const answers = ['NO', 'NO, still running.', '**YES.** The download is finished.']
  const ask = vi.fn(async (_question: string) => answers.shift()!)
  const done = vi.fn()
  new Lookout({ seq: () => seq, ask, done }).start('the download is finished')
  await vi.advanceTimersByTimeAsync(3000)
  await vi.advanceTimersByTimeAsync(LOOKOUT_MS * 5)
  expect(ask).toHaveBeenCalledTimes(1)
  seq++; await vi.advanceTimersByTimeAsync(LOOKOUT_MS)
  seq++; await vi.advanceTimersByTimeAsync(LOOKOUT_MS)
  seq++; await vi.advanceTimersByTimeAsync(LOOKOUT_MS * 3)
  expect(ask).toHaveBeenCalledTimes(3)
  expect(done.mock.calls).toEqual([['The download is finished.']])
})
test('gives up after an hour or three failures, and never speaks after it was stopped', async () => {
  const done = vi.fn()
  const broken = new Lookout({ seq: () => 1, ask: async () => { throw new Error('offline') }, done })
  broken.start('x is done')
  await vi.advanceTimersByTimeAsync(LOOKOUT_MS * 4)
  expect(done.mock.calls).toEqual([['I had to stop watching for this: x is done. My AI did not answer.']])
  const never = new Lookout({ seq: () => 1, ask: async () => 'NO', done })
  never.start('y')
  await vi.advanceTimersByTimeAsync(62 * 60_000)
  expect(done).toHaveBeenLastCalledWith('I watched the screen for an hour, but I did not see this: y.')
  done.mockClear()
  const slow = new Lookout({ seq: () => 1, ask: () => new Promise((yes) => setTimeout(() => yes('YES'), 5000)), done })
  slow.start('z')
  await vi.advanceTimersByTimeAsync(4000)
  slow.stop()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(done).not.toHaveBeenCalled()
})
test('understands the commands', () => {
  const say = (text: string) => understand(text, { now: Date.now(), city: '', address: 'sir', waiting: false }) as any
  for (const t of ['watch my screen', 'show me my screen', 'keep an eye on my screen', 'Watch my screen live']) expect(say(t), t).toMatchObject({ tool: 'watch_screen', input: { action: 'start' } })
  for (const t of ['stop watching', 'stop watching my screen', 'look away']) expect(say(t), t).toMatchObject({ tool: 'watch_screen', input: { action: 'stop' } })
  expect(say('watch my screen and tell me when the download is finished')).toMatchObject({ input: { action: 'start', tell_me_when: 'the download is finished' } })
  expect(say("what's on my screen")).toMatchObject({ tool: 'see_screen' })
  for (const [t, l] of [['покажи мій екран', 'uk'], ['zeig mir meinen Bildschirm', 'de'], ['muéstrame mi pantalla', 'es']] as const) expect(say(toEnglish(t, l) ?? ''), t).toMatchObject({ tool: 'watch_screen', input: { action: 'start' } })
  for (const [t, l] of [['перестань дивитися', 'uk'], ['hör auf zuzuschauen', 'de'], ['deja de mirar', 'es']] as const) expect(say(toEnglish(t, l) ?? ''), t).toMatchObject({ tool: 'watch_screen', input: { action: 'stop' } })
})

test('the live screen gets smaller when the connection falls behind, and sharper again when it can', () => {
  const pace = new Pace(false)
  let now = 1000, level = pace.level
  const run = (seconds: number, took: () => number) => { for (let i = 0; i < seconds * 10; i++) { now += 100; pace.arrived(took(), now) } return pace.level }
  expect(run(3, () => 60)).toBe(level)
  expect(run(10, () => 60)).toBe(0)
  level = run(3, () => 700); expect(level).toBeGreaterThan(1)
  expect(run(60, () => 700)).toBe(LEVELS.length - 1)
  expect(run(60, () => 80)).toBe(0)
  // Not enlarged, the sharpest pictures are not worth it.
  pace.sharp = false; expect(run(5, () => 80)).toBe(1); expect(pace.room).toBe(8)
  run(1, () => 1500); expect(pace.room).toBeLessThan(4)
  // A long way alone is no reason for a worse picture.
  const far = new Pace(true); now = 1000; for (let i = 0; i < 200; i++) { now += 100; far.arrived(260 + (i % 3) * 10, now) }
  expect(far.level).toBe(0)
})
