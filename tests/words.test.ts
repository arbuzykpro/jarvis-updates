import { expect, it } from 'vitest'
import { ALIKE, difference, pack, SIZE, unpack, WordLearner, WordSpotter } from '../src/renderer/src/words'

/** A made-up sound: a path through the space of sounds, chosen by a seed. */
const sound = (seed: number, length: number, noise = 0) => Array.from({ length }, (_, t) => Float32Array.from({ length: SIZE }, (_, i) => 60 * Math.sin(seed * (i + 1) * 1.7 + (t / length) * 5 * Math.sin(seed + i)) + noise * Math.sin(t * 31 + i * 17)))
const unit = (steps: Float32Array[]) => pack(steps.map((v) => { const n = Math.hypot(...v); return v.map((x) => x / n) }))

it('keeps a recording small and faithful', () => {
  const text = unit(sound(1, 20))
  expect(text.length).toBeLessThan(3000)
  expect(unpack(text)).toHaveLength(20)
  expect(difference(text, text)).toBeLessThan(0.01)
  expect(difference(text, unit(sound(1, 26)))).toBeLessThan(ALIKE)
  expect(difference(text, unit(sound(2, 20)))).toBeGreaterThan(ALIKE)
})

it('learns a word and hears it again', () => {
  const learn = (length: number) => {
    const learner = new WordLearner()
    const steps = [...sound(9, 12), ...sound(3, length), ...sound(9, 12)]
    for (let ms = 0, k = 0; ms < 8000; ms += 32) {
      const fresh = (k + 1) * 80 <= ms + 32 && steps[k] ? [steps[k++]!] : []
      const done = learner.feed(ms > 960 && ms < 960 + length * 80 ? 0.9 : 0.1, fresh)
      if (done) return done
    }
    return null
  }
  const samples = [learn(14)!, learn(15)!, learn(16)!]
  expect(samples.every((s) => s.length > 1000)).toBe(true)
  const heard = (steps: Float32Array[]) => { const w = new WordSpotter([{ name: 'x', samples }]); return Math.max(...steps.map((s) => w.feed(s))) }
  expect(heard([...sound(9, 12), ...sound(3, 15, 4), ...sound(9, 8)])).toBeGreaterThan(0)
  expect(heard([...sound(9, 12), ...sound(5, 15), ...sound(7, 20)])).toBeLessThan(0)
  expect(learn(2)).toBe('short')
  expect(new WordSpotter().feed(sound(1, 1)[0]!)).toBeLessThan(0)
})
it('gives up when nobody speaks', () => {
  const learner = new WordLearner()
  let last: string | null = null
  for (let i = 0; i < 300 && !last; i++) last = learner.feed(0, [])
  expect(last).toBe('timeout')
})
