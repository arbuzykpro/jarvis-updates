import { afterEach, expect, it, vi } from 'vitest'
import { understand } from '../src/main/instant'
import { plan } from '../src/main/places'
import { mapFile } from '../src/main/tiles'
import { SCALES, scaleOf } from '../src/shared/scale'

const S = { now: 0, city: '', address: 'sir', waiting: false }
const ask = (text: string) => understand(text, S)
afterEach(() => vi.unstubAllGlobals())

it.each(['look at my screen', "what's on my screen?", 'what is on my screen right now', 'what do you see on my screen', 'Jarvis, check my screen please'])('looks at the screen: %s', (t) => expect(ask(t)).toMatchObject({ tool: 'see_screen' }))
it('opens, closes and moves the map', () => {
  expect(ask('open the map')).toEqual({ special: 'map' })
  expect(ask('show me the map')).toEqual({ special: 'map' })
  expect(ask('close the map')).toEqual({ special: 'close-map' })
  expect(ask('show me Mount Everest on the map')).toMatchObject({ tool: 'show_map', input: { stops: [{ place: 'Mount Everest' }] } })
  expect(ask('show Lviv on the map')).toMatchObject({ tool: 'show_map', input: { stops: [{ place: 'Lviv' }] } })
})
it.each(['show me that on the map', 'show me where the war started and what happened on the map', 'show me what happened in 1812 on the map'])('leaves "%s" to the AI', (t) => expect(ask(t)).toBeNull())

const place = (name: string, lon: number, lat: number) => ({ features: [{ geometry: { coordinates: [lon, lat] }, properties: { name, country: 'X', countrycode: 'XX' } }] })
it('finds the places of a story and names the ones it cannot', async () => {
  vi.stubGlobal('fetch', async (u: string | URL) => { const q = new URL(String(u)).searchParams.get('q')!; return new Response(JSON.stringify(q.includes('Nowhere') ? { features: [] } : place(q, 10, 50))) })
  const { story, missing } = await plan('T', [{ place: 'Alpha', what: 'It begins.' }, { place: 'Nowhere' }], true, undefined as never)
  expect(story.stops).toMatchObject([{ name: 'Alpha', lon: 10, lat: 50, what: 'It begins.' }])
  expect(missing).toEqual(['Nowhere'])
})
it('hands out map data only for proper addresses', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (u: string) => { asked.push(u); return new Response(u.endsWith('/planet') ? JSON.stringify({ tiles: ['https://tiles.openfreemap.org/planet/x/{z}/{x}/{y}.pbf'] }) : 'data') })
  expect(await mapFile('/assets/index.js')).toBeNull()
  for (const bad of ['/map/t/../../x.pbf', '/map/t/1/2/3.json', '/map/f/Other/0-255.pbf', '/map/https://example.com', '/map/f/Noto Sans Regular/..%2f.pbf']) expect((await mapFile(bad))!.status).toBe(404)
  expect(asked).toEqual([])
  expect((await mapFile('/map/t/1/0/1.pbf'))!.status).toBe(200)
  expect((await mapFile('/map/f/Noto%20Sans%20Regular/0-255.pbf'))!.status).toBe(200)
  expect(asked).toEqual(['https://tiles.openfreemap.org/planet', 'https://tiles.openfreemap.org/planet/x/1/0/1.pbf', 'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf'])
  vi.stubGlobal('fetch', async () => { throw new Error('offline') })
  expect((await mapFile('/map/t/1/0/1.pbf'))!.status).toBe(503)
})

it('space and the smallest things are found by name', () => {
  expect(scaleOf('the whole galaxy')?.id).toBe('galaxy')
  expect(scaleOf('an atom')?.id).toBe('atom')
  expect(scaleOf('Saturn')?.id).toBe('saturn')
  expect(scaleOf('Lviv')).toBeNull()
  expect(ask('show me the solar system')).toMatchObject({ tool: 'show_scale', input: { stops: ['solar'] } })
  expect(ask('show me an atom on the map')).toMatchObject({ tool: 'show_scale', input: { stops: ['atom'] } })
  expect(ask('zoom out to the universe')).toMatchObject({ tool: 'show_scale', input: { stops: ['universe'] } })
  expect(ask('open YouTube')).not.toMatchObject({ tool: 'show_scale' })
})
it('from large to small, every size only once', () => {
  expect(new Set(SCALES.map((s) => s.id)).size).toBe(SCALES.length)
  for (const s of SCALES) expect(scaleOf(s.short)?.id ?? s.id).toBe(s.id)
})

it('asks a second service when the first does not answer', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (u: string | URL) => {
    asked.push(new URL(String(u)).host)
    if (String(u).includes('photon')) throw new Error('down')
    return new Response(JSON.stringify({ features: [{ bbox: [22, 44, 40, 52], geometry: { coordinates: [31, 49] }, properties: { name: 'Ukraine', addresstype: 'country', address: { country: 'Ukraine', country_code: 'ua' } } }] }))
  })
  const { story } = await plan('', [{ place: 'Spareland' }, { place: 'Spareland two' }], false)
  expect(story.stops[0]).toEqual({ name: 'Ukraine', full: 'Ukraine', lon: 31, lat: 49, box: [22, 44, 40, 52], country: 'UA' })
  expect(asked.filter((h) => h.includes('photon'))).toHaveLength(1)
})
