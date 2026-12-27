import type { MapStop, MapStory } from '../shared/types'
import { readWithin, request } from './http'

interface Found { properties: { name?: string; street?: string; housenumber?: string; city?: string; state?: string; country?: string; countrycode?: string; type?: string; osm_key?: string; extent?: [number, number, number, number] }; geometry: { coordinates: [number, number] } }

const known = new Map<string, Promise<MapStop | null>>()

/** Asks Photon, a free search for OpenStreetMap that needs no key. */
async function ask(name: string, signal?: AbortSignal): Promise<Found[]> {
  const response = await request(`https://photon.komoot.io/api/?limit=5&lang=en&q=${encodeURIComponent(name)}`, {}, { service: 'network', timeoutMs: 5000, retries: 0, signal })
  return (await readWithin(response.json() as Promise<{ features?: Found[] }>, 5000, 'network')).features ?? []
}
interface Spare { bbox?: [number, number, number, number]; geometry: { coordinates: [number, number] }; properties: { name?: string; display_name?: string; addresstype?: string; address?: Record<string, string | undefined> } }
let free = 0
/** OpenStreetMap's own search, for when Photon does not answer. Its rules allow one question a second. */
async function spare(name: string, signal?: AbortSignal): Promise<MapStop | null> {
  const wait = Math.max(0, free - Date.now())
  free = Date.now() + wait + 1100
  if (wait) await new Promise((r) => setTimeout(r, wait))
  signal?.throwIfAborted()
  const response = await request(`https://nominatim.openstreetmap.org/search?format=geojson&limit=1&addressdetails=1&accept-language=en&q=${encodeURIComponent(name)}`, { headers: { 'User-Agent': 'desktop-voice-assistant/1.0' } }, { service: 'network', timeoutMs: 8000, retries: 0, signal })
  const place = (await readWithin(response.json() as Promise<{ features?: Spare[] }>, 8000, 'network')).features?.[0]
  if (!place) return null
  const { address = {}, ...p } = place.properties
  const country = p.addresstype === 'country'
  const own = p.name || p.display_name?.split(',')[0] || name
  const [lon, lat] = place.geometry.coordinates
  return {
    name: own, full: [...new Set([own, address.city ?? address.town, country ? '' : address.country])].filter(Boolean).join(', '), lon, lat,
    ...(place.bbox ? { box: place.bbox } : {}),
    ...(country && address.country_code ? { country: address.country_code.toUpperCase() } : {})
  }
}
/** Shops and offices are often named after a city. They count only if their own name was asked for. */
const fits = (name: string) => ({ properties: p }: Found) => !/^(?:shop|office|craft|amenity|highway)$/.test(p.osm_key ?? '') || p.name?.toLowerCase() === name.split(',')[0]!.trim().toLowerCase()
let rested = 0
async function search(name: string, signal?: AbortSignal): Promise<MapStop | null> {
  if (Date.now() >= rested) {
    try { return await photon(name, signal) } catch (e) {
      if (signal?.aborted) throw e
      // Not asked again for a while, so a story does not wait for it at every stop.
      rested = Date.now() + 5 * 60_000
    }
  }
  return spare(name, signal)
}
async function photon(name: string, signal?: AbortSignal): Promise<MapStop | null> {
  const found = await ask(name, signal)
  let place = found.find(fits(name))
  // "New York City, USA" finds only shops, "New York City" finds the city.
  if (!place && name.includes(',')) place = (await ask(name.split(',')[0]!, signal)).find(fits(name))
  place ??= found[0]
  if (!place) return null
  const p = place.properties
  const [lon, lat] = place.geometry.coordinates
  const own = p.name ?? [p.street, p.housenumber].filter(Boolean).join(' ')
  const full = [...new Set([own, p.city, p.type === 'country' ? '' : p.country])].filter(Boolean).join(', ')
  return {
    name: own || full, full, lon, lat,
    // Photon gives west, north, east, south.
    ...(p.extent ? { box: [p.extent[0], p.extent[3], p.extent[2], p.extent[1]] as [number, number, number, number] } : {}),
    ...(p.type === 'country' && p.countrycode ? { country: p.countrycode } : {})
  }
}

export function locate(name: string, signal?: AbortSignal): Promise<MapStop | null> {
  const key = name.trim().toLowerCase()
  const before = known.get(key)
  if (before) return before
  const found = search(name.trim(), signal)
  known.set(key, found)
  // A failed search is tried again next time.
  found.catch(() => known.delete(key))
  if (known.size > 200) known.delete(known.keys().next().value!)
  return found
}

export interface PlannedStop { place: string; what?: string; when?: string }

/** Turns names into a story the map can show. Names that cannot be found are reported, never guessed. */
export async function plan(title: string, stops: PlannedStop[], connect: boolean, signal?: AbortSignal): Promise<{ story: MapStory; missing: string[] }> {
  const found: MapStop[] = []
  const missing: string[] = []
  // One after the other, because the service is free and shared.
  for (const { place, what, when } of stops) {
    const at = await locate(place, signal)
    if (at) found.push({ ...at, ...(what ? { what } : {}), ...(when ? { when } : {}) })
    else missing.push(place)
  }
  return { story: { title, stops: found, connect: connect && found.length > 1 }, missing }
}
