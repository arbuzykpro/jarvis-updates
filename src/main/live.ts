import { QUAKES_URL, readQuakes, readStation, seaAt, STATION_URL, stationAt, type Fix, type LiveName, type Quake } from '../shared/live'

/** The live data of the map. From the US Geological Survey and wheretheiss.at: free, without a key. Nothing about the user is sent. */
const kept = new Map<string, { until: number; value: Promise<unknown> }>()
function ask<T>(name: string, ms: number, read: () => Promise<T>): Promise<T> {
  const old = kept.get(name)
  if (old && old.until > Date.now()) return old.value as Promise<T>
  const value = read()
  kept.set(name, { until: Date.now() + ms, value })
  value.catch(() => kept.delete(name))
  return value
}
async function json(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error('The service for live data is not answering.')
  return response.json()
}
export const station = (): Promise<Fix[]> => ask('station', 9 * 60_000, async () => {
  const fixes = readStation(await json(STATION_URL(Date.now())))
  if (fixes.length < 2) throw new Error('The position of the space station is not known at the moment.')
  return fixes
})
export const quakes = (): Promise<Quake[]> => ask('quakes', 3 * 60_000, async () => readQuakes(await json(QUAKES_URL)))

/** Answers the window's requests below /map/live/, or null for anything else. */
export async function liveFile(path: string): Promise<Response | null> {
  const name = /^\/map\/live\/(station|quakes)$/.exec(path)?.[1] as Exclude<LiveName, 'night'> | undefined
  if (!name) return null
  try { return Response.json(await (name === 'station' ? station() : quakes())) } catch { return new Response('Offline', { status: 503 }) }
}

type Ring = [number, number][]
interface Land { properties: { name: string }; geometry: { type: string; coordinates: unknown } }
let lands: Promise<Land[]> | null = null
const load = () => (lands ??= Promise.all([import('../renderer/src/world.json'), import('topojson-client')]).then(([world, { feature }]) => {
  const w = (world as { default: unknown }).default as Parameters<typeof feature>[0]
  return (feature(w, w.objects.countries!) as unknown as { features: Land[] }).features
}))
/** The country or the sea at a place. */
export async function whereIs(lon: number, lat: number): Promise<string> {
  const hit = (ring: Ring) => { let inside = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i]!, [c, d] = ring[j]!; if ((b > lat) !== (d > lat) && lon < ((c - a) * (lat - b)) / (d - b) + a) inside = !inside } return inside }
  const found = (await load()).find(({ geometry: g }) => (g.type === 'Polygon' ? [g.coordinates as Ring[]] : g.coordinates as Ring[][]).some(([ring]) => hit(ring!)))
  return found?.properties.name ?? seaAt(lon, lat)
}
export async function stationNow(): Promise<{ fix: Fix; over: string }> {
  const fix = stationAt(await station(), Date.now() / 1000)
  if (!fix) { kept.delete('station'); throw new Error('The position of the space station is not known at the moment.') }
  return { fix, over: await whereIs(fix.lon, fix.lat) }
}
