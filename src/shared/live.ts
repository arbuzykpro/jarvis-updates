/** What is happening on the Earth right now: where it is day, where the space station is, and where the ground shook. */
export const LIVE = ['night', 'station', 'quakes'] as const
export type LiveName = (typeof LIVE)[number]
export const LIVE_TEXT: Record<LiveName, string> = { night: 'Day and night', station: 'Space station', quakes: 'Earthquakes' }

export interface Quake { place: string; size: number; at: number; lon: number; lat: number; depth: number }
/** Where the station is at a moment. `t` is in seconds. */
export interface Fix { t: number; lon: number; lat: number; altitude: number; speed: number }

const RAD = Math.PI / 180
const turn = (lon: number) => ((lon + 180) % 360 + 360) % 360 - 180

/** The place where the sun is straight overhead. Exact to a few hundredths of a degree. */
export function sunAt(ms: number): { lon: number; lat: number } {
  const n = ms / 86_400_000 + 2440587.5 - 2451545
  const g = (357.529 + 0.98560028 * n) * RAD
  const q = 280.459 + 0.98564736 * n
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD
  const e = (23.439 - 0.00000036 * n) * RAD
  const right = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / RAD
  const sidereal = 280.46061837 + 360.98564736629 * n
  return { lon: turn(right - sidereal), lat: Math.asin(Math.sin(e) * Math.sin(l)) / RAD }
}
/** How high the sun stands over a place, in degrees. Below zero it has set. */
export function sunHeight(lon: number, lat: number, sun: { lon: number; lat: number }): number {
  return Math.asin(Math.sin(lat * RAD) * Math.sin(sun.lat * RAD) + Math.cos(lat * RAD) * Math.cos(sun.lat * RAD) * Math.cos((lon - sun.lon) * RAD)) / RAD
}

/** Degrees the Earth turns in a second. */
const SPIN = 360.98564736629 / 86_400
/** Where the station is between two known moments. Its path is a circle only in space, so the turning of the Earth is taken out and put back. */
export function stationAt(fixes: readonly Fix[], t: number): Fix | null {
  const next = fixes.findIndex((f) => f.t >= t)
  if (next < 0 || (next === 0 && fixes[0]!.t !== t)) return null
  if (next === 0) return fixes[0]!
  const a = fixes[next - 1]!, b = fixes[next]!
  const part = (t - a.t) / (b.t - a.t)
  const vector = (f: Fix) => { const lon = (f.lon + SPIN * (f.t - a.t)) * RAD, lat = f.lat * RAD; return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)] as const }
  const p = vector(a), q = vector(b)
  const angle = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])))
  const [x, y, z] = p.map((v, i) => angle < 1e-6 ? v : (Math.sin((1 - part) * angle) * v + Math.sin(part * angle) * q[i]!) / Math.sin(angle)) as [number, number, number]
  return { t, lon: turn(Math.atan2(y, x) / RAD - SPIN * (t - a.t)), lat: Math.asin(Math.max(-1, Math.min(1, z))) / RAD, altitude: a.altitude + (b.altitude - a.altitude) * part, speed: a.speed + (b.speed - a.speed) * part }
}

const STEP = 600
/** The moments to ask for: a little before now, and one whole orbit ahead. */
export const stationTimes = (now: number): number[] => Array.from({ length: 10 }, (_, i) => Math.floor(now / 1000) + (i - 1) * STEP)
export const STATION_URL = (now: number) => `https://api.wheretheiss.at/v1/satellites/25544/positions?timestamps=${stationTimes(now).join(',')}&units=kilometers`
export const QUAKES_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson'

const num = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? v : NaN
/** Reads the answer of the station service. Anything odd is left out. */
export function readStation(raw: unknown): Fix[] {
  if (!Array.isArray(raw)) return []
  return raw.map((r: Record<string, unknown>) => ({ t: num(r?.timestamp), lon: num(r?.longitude), lat: num(r?.latitude), altitude: num(r?.altitude), speed: num(r?.velocity) }))
    .filter((f) => Object.values(f).every(Number.isFinite) && Math.abs(f.lat) <= 90 && Math.abs(f.lon) <= 180).toSorted((a, b) => a.t - b.t)
}
/** Reads the list of earthquakes, strongest first. */
export function readQuakes(raw: unknown): Quake[] {
  const list = (raw as { features?: unknown[] })?.features
  if (!Array.isArray(list)) return []
  return (list as { properties?: Record<string, unknown>; geometry?: { coordinates?: unknown[] } }[]).map((f) => ({ place: String(f?.properties?.place ?? '').slice(0, 120) || 'An unnamed place', size: num(f?.properties?.mag), at: num(f?.properties?.time), lon: num(f?.geometry?.coordinates?.[0]), lat: num(f?.geometry?.coordinates?.[1]), depth: num(f?.geometry?.coordinates?.[2]) }))
    .filter((q) => Number.isFinite(q.size) && Number.isFinite(q.at) && Number.isFinite(q.lon) && Math.abs(q.lat) <= 90).toSorted((a, b) => b.size - a.size).slice(0, 400)
}

/** Seas as rough boxes: west, east, south, north. Smaller ones first. */
const SEAS: [string, number, number, number, number][] = [
  ['the Mediterranean Sea', -5, 36, 31, 44], ['the Black Sea', 28, 41, 41, 47], ['the Caribbean Sea', -87, -61, 10, 21], ['the Gulf of Mexico', -97, -82, 19, 30], ['the North Sea', -3, 8, 52, 60], ['the Arabian Sea', 52, 74, 6, 24], ['the Bay of Bengal', 80, 95, 7, 21], ['the South China Sea', 106, 120, 4, 22], ['the Tasman Sea', 150, 172, -46, -30],
  ['the Southern Ocean', -180, 180, -90, -60], ['the Arctic Ocean', -180, 180, 72, 90],
  ['the Indian Ocean', 20, 115, -60, 25], ['the South Atlantic', -68, 20, -60, 0], ['the North Atlantic', -80, 0, 0, 72]
]
export function seaAt(lon: number, lat: number): string {
  const found = SEAS.find(([, w, e, s, n]) => lon >= w && lon <= e && lat >= s && lat <= n)
  return found ? found[0] : lat >= 0 ? 'the North Pacific' : 'the South Pacific'
}

export const sayStation = (f: Fix, over: string): string => `The International Space Station is over ${over} right now, ${Math.round(f.altitude)} kilometres up, moving at ${(Math.round(f.speed / 100) * 100).toLocaleString('en-GB')} kilometres an hour.`
export function sayQuakes(quakes: readonly Quake[]): string {
  const [first, second] = quakes
  if (!first) return 'No earthquake of size 2.5 or more was reported in the last day.'
  const one = (q: Quake) => `${q.size.toFixed(1)}, ${q.place.replace(/\b(\d+) km\b/, '$1 kilometres').replace(/\b([NSEW]{1,3}) of\b/, (_, d: string) => `${[...d].map((c) => ({ N: 'north', S: 'south', E: 'east', W: 'west' })[c]).join('-')} of`)}`
  return `${quakes.length} earthquake${quakes.length === 1 ? ' was' : 's were'} reported in the last day. The strongest had a magnitude of ${one(first)}.${second ? ` Then ${one(second)}.` : ''}`
}
