import { liveFile } from './live'

/** The map's data, fetched here so that the window itself never talks to the internet. From OpenFreeMap: free, without a key. */
const HOST = 'https://tiles.openfreemap.org'
let template: Promise<string> | null = null

async function get(url: string): Promise<Response> {
  return fetch(url, { signal: AbortSignal.timeout(15_000) })
}
/** The address of the tiles changes with every new edition of the map. */
const tiles = () => (template ??= get(`${HOST}/planet`).then(async (r) => {
  const address = r.ok && ((await r.json()) as { tiles?: string[] }).tiles?.[0]
  if (!address || !address.startsWith(`${HOST}/`)) throw new Error('No map tiles')
  return address
}).catch((error: unknown) => { template = null; throw error }))

/** Answers the window's requests below /map/, or null for anything else. */
export async function mapFile(path: string): Promise<Response | null> {
  if (!path.startsWith('/map/')) return null
  const live = await liveFile(path)
  if (live) return live
  const tile = /^\/map\/t\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})\.pbf$/.exec(path)
  const font = /^\/map\/f\/(Noto(?:%20| )Sans(?:%20| )(?:Regular|Bold))\/(\d{1,5}-\d{1,5})\.pbf$/.exec(path)
  const past = /^\/map\/past\/([0-8])\/(\d{1,3})\/(\d{1,3})\.pbf$/.exec(path)
  if (past) {
    try {
      const response = await get(`https://vtiles.openhistoricalmap.org/maps/ohm_admin/${past[1]}/${past[2]}/${past[3]}.pbf`)
      if (!response.ok) return new Response('Not found', { status: response.status === 404 ? 404 : 502 })
      return new Response(await response.arrayBuffer(), { headers: { 'Content-Type': 'application/x-protobuf', 'X-Content-Type-Options': 'nosniff' } })
    } catch { return new Response('Offline', { status: 503 }) }
  }
  if (!tile && !font) return new Response('Not found', { status: 404 })
  try {
    const url = tile ? (await tiles()).replace('{z}', tile[1]!).replace('{x}', tile[2]!).replace('{y}', tile[3]!) : `${HOST}/fonts/${encodeURIComponent(decodeURIComponent(font![1]!))}/${font![2]}.pbf`
    const response = await get(url)
    if (response.status === 404 && tile) template = null
    if (!response.ok) return new Response('Not found', { status: response.status === 404 ? 404 : 502 })
    return new Response(await response.arrayBuffer(), { headers: { 'Content-Type': 'application/x-protobuf', 'X-Content-Type-Options': 'nosniff' } })
  } catch { return new Response('Offline', { status: 503 }) }
}
