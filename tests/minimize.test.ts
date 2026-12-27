import { expect, it } from 'vitest'
import { understand } from '../src/main/instant'
import { allOutcome } from '../src/main/tools/minimize'

const ask = (text: string) => understand(text, { now: 0, city: '', address: 'sir', waiting: false })
it.each(['minimise everything', 'minimize all', 'Jarvis, minimise every open application at once', 'minimize all my windows', 'can you minimise all open apps', 'hide all windows', 'show the desktop', 'minimise everything on my pc'])('minimises all: %s', (t) => expect(ask(t)).toMatchObject({ tool: 'minimize', input: { action: 'minimize' } }))
it.each(['restore all windows', 'bring back everything', 'bring everything back', 'bring back my windows'])('brings all back: %s', (t) => expect(ask(t)).toMatchObject({ tool: 'minimize', input: { action: 'restore' } }))
it('takes one program by name, and leaves the unclear to the AI', () => {
  expect(ask('minimise the Chrome window')).toMatchObject({ tool: 'minimize', input: { action: 'minimize', app: 'Chrome' } })
  expect((ask('minimise everything') as { input: object }).input).not.toHaveProperty('app')
  for (const t of ['minimise it', 'minimise everything except Chrome', 'minimise Chrome and open Steam']) expect(ask(t)).toBeNull()
})
it('says what really happened', () => {
  expect(allOutcome('minimize', 4, 0).said).toBe('Everything is minimised.')
  expect(allOutcome('minimize', 4, 1).said).toContain('one window')
  expect(allOutcome('minimize', 0, 0).said).toContain('already')
  expect(() => allOutcome('minimize', 3, 3)).toThrow()
  expect(allOutcome('restore', 0, 3).said).toContain('back')
  expect(allOutcome('restore', 2, 2).said).toContain('nothing')
})
