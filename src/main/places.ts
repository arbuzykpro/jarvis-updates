import type { MapStop, MapStory } from '../shared/types'
import { readWithin, request } from './http'

interface Found { properties: { name?: string; street?: string; housenumber?: string; city?: string; state?: string; country?: string; countrycode?: string; type?: string; extent?: [number, number, number, number] }; geometry: { coordinates: [number, number] } }

const known = new Map<string, Promise<MapStop | null>>()

/** Finds one place with Photon, a free search for OpenStreetMap that needs no key. */
async function search(name: string, signal?: AbortSignal): Promise<MapStop | null> {
  const response = await request(`https://photon.komoot.io/api/?limit=1&lang=en&q=${encodeURIComponent(name)}`, {}, { service: 'network', timeoutMs: 8000, retries: 1, signal })
  const { features } = await readWithin(response.json() as Promise<{ features?: Found[] }>, 8000, 'network')
  const place = features?.[0]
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
