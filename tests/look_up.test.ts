import { afterEach, expect, it, vi } from 'vitest'
import tool from '../src/main/tools/look_up'

const page = { batchcomplete: '', query: { pages: { 1: { title: 'Lahore Fort', extract: 'A citadel.', index: 1, fullurl: 'https://en.wikipedia.org/wiki/Lahore_Fort' } } } }
const answers = (...bodies: object[]) => { const f = vi.fn(async () => Response.json(bodies.length > 1 ? bodies.shift()! : bodies[0]!)); vi.stubGlobal('fetch', f); return f }
const run = () => tool.run({ topic: 'Lahore Fort' }, { signal: undefined } as never)
afterEach(() => { vi.unstubAllGlobals() })

it('tries again after an empty answer', async () => {
  const f = answers({ batchcomplete: '' }, page)
  expect(await run()).toEqual([{ title: 'Lahore Fort', text: 'A citadel.', source: 'https://en.wikipedia.org/wiki/Lahore_Fort' }])
  expect(f).toHaveBeenCalledTimes(2)
})
it('tells a failing Wikipedia from an unknown topic', async () => {
  answers({ error: { code: 'x' } })
  await expect(run()).rejects.toThrow(/not answering/)
  answers({ batchcomplete: '' })
  await expect(run()).rejects.toThrow(/Nothing was found/)
})
