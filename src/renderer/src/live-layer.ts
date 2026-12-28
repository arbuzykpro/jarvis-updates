import { Marker, type CanvasSource, type GeoJSONSource, type Map as MapView } from 'maplibre-gl'
import { locale } from './lang'
import { LIVE, LIVE_TEXT, stationAt, sunAt, sunHeight, type Fix, type LiveName, type Quake } from '../../shared/live'
import { el } from './dom'
import { colour } from './theme'

const css = (name: string) => `rgb(${colour(name).replaceAll(' ', ',')})`
const SIZE = 256
const EDGE = 85.0511
const nothing = { type: 'FeatureCollection' as const, features: [] }
const ago = (ms: number) => { const m = Math.round((Date.now() - ms) / 60_000); return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago` }

/** What happens on the Earth right now, drawn over the map: day and night, the space station and earthquakes. */
export class LiveLayer {
  readonly bar = el('div', { className: 'live' })
  private readonly on = new Set<LiveName>()
  private readonly says = el('small', { role: 'status' })
  private readonly buttons = new Map<LiveName, HTMLButtonElement>()
  private readonly shade = document.createElement('canvas')
  private readonly ship: Marker
  private fixes: Fix[] = []
  private quakes: Quake[] = []
  private timer = 0
  private night = 0
  private asked: Partial<Record<LiveName, number>> = {}
  private trouble = ''
  private picked = ''
  private gone = false

  /** `get` fetches the live data, `over` names the country or sea at a place, `touched` stops a running tour. */
  constructor(private readonly map: MapView, private readonly get: (what: 'station' | 'quakes') => Promise<unknown>, private readonly over: (lon: number, lat: number) => string, private readonly touched: () => void) {
    this.shade.width = this.shade.height = SIZE
    const icon = el('button', { type: 'button', className: 'ship', title: 'International Space Station', onclick: (e) => { e.stopPropagation(); this.visit() } }, el('i'), el('span', {}, 'ISS'))
    this.ship = new Marker({ element: icon, opacityWhenCovered: '0.15' })
    for (const name of LIVE) {
      const b = el('button', { type: 'button', onclick: () => { this.touched(); this.toggle(name) } }, LIVE_TEXT[name])
      b.dataset.live = name
      b.ariaPressed = 'false'
      this.buttons.set(name, b)
    }
    this.bar.append(el('div', {}, ...this.buttons.values()), this.says)
    map.on('click', 'live-quakes', (e) => {
      const p = e.features?.[0]?.properties
      if (!p) return
      this.touched()
      this.picked = `Magnitude ${Number(p.size).toFixed(1)}, ${p.place}, ${ago(Number(p.at))}, ${Math.round(Number(p.depth))} km deep`
      this.tell()
    })
    map.on('mouseenter', 'live-quakes', () => { map.getCanvas().style.cursor = 'pointer' })
    map.on('mouseleave', 'live-quakes', () => { map.getCanvas().style.cursor = '' })
  }
  remove(): void { this.gone = true; clearInterval(this.timer) }

  /** Shows exactly these. */
  show(names: readonly LiveName[]): void {
    this.on.clear()
    for (const n of names) this.on.add(n)
    this.changed()
    if (names.includes('station')) void this.load().then(() => { if (names.length === 1) this.visit() })
  }
  private toggle(name: LiveName): void {
    if (!this.on.delete(name)) this.on.add(name)
    this.changed()
    if (name === 'station' && this.on.has('station')) void this.load().then(() => this.visit())
  }
  private changed(): void {
    this.picked = ''
    for (const [name, b] of this.buttons) b.ariaPressed = String(this.on.has(name))
    clearInterval(this.timer)
    this.timer = this.on.size ? window.setInterval(() => this.tick(), 1000) : 0
    this.draw()
    void this.load()
  }
  private visit(): void {
    const now = this.now()
    if (now) this.map.flyTo({ center: [now.lon, now.lat], zoom: 2.4, pitch: 0, bearing: 0, duration: 2600, essential: true })
  }
  private now(): Fix | null { return stationAt(this.fixes, Date.now() / 1000) }

  /** Also waits for what was asked for a moment ago. */
  private loading: Promise<void> = Promise.resolve()
  private load(): Promise<void> { const before = this.loading; return (this.loading = Promise.all([before, this.fetch()]).then(() => {})) }
  private async fetch(): Promise<void> {
    const due = (['station', 'quakes'] as const).filter((n) => this.on.has(n) && Date.now() > (this.asked[n] ?? 0))
    await Promise.all(due.map(async (name) => {
      // Tried again soon after a failure, and otherwise when there is something new.
      this.asked[name] = Date.now() + 15_000
      try {
        const got = await this.get(name)
        if (this.gone) return
        if (name === 'station') this.fixes = got as Fix[]; else this.quakes = got as Quake[]
        this.asked[name] = Date.now() + (name === 'station' ? 10 : 4) * 60_000
        this.trouble = ''
      } catch { this.trouble = 'The live data is not available at the moment.' }
    }))
    if (due.length && !this.gone) this.draw()
  }
  private tick(): void {
    if (document.hidden) return
    void this.load()
    if (this.on.has('station')) this.move()
    if (this.on.has('night') && Date.now() - this.night > 60_000) this.darken()
    this.tell()
  }

  private move(): void {
    const now = this.now()
    if (!now || !this.on.has('station')) { this.ship.remove(); return }
    this.ship.setLngLat([now.lon, now.lat])
    if (!this.ship.getElement().isConnected) this.ship.addTo(this.map)
  }
  /** Day keeps a warm light, night gets dark, with dusk between them. */
  private darken(): void {
    this.night = Date.now()
    const g = this.shade.getContext('2d')!
    const image = g.createImageData(SIZE, SIZE)
    const sun = sunAt(this.night)
    const warm = colour('--h').split(' ').map(Number) as [number, number, number]
    for (let y = 0; y < SIZE; y++) {
      const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / SIZE))) * 180 / Math.PI
      for (let x = 0; x < SIZE; x++) {
        const height = sunHeight((x + 0.5) / SIZE * 360 - 180, lat, sun)
        const day = Math.max(0, Math.min(1, (height + 1) / 12)), dark = Math.max(0, Math.min(1, (1 - height) / 13))
        const [r, gr, b, alpha] = dark > 0 ? [0, 0, 4, 0.72 * dark] : [...warm, 0.1 * day]
        image.data.set([r!, gr!, b!, Math.round(alpha! * 255)], (y * SIZE + x) * 4)
      }
    }
    g.putImageData(image, 0, 0)
    const source = this.map.getSource<CanvasSource>('live-night')
    if (source) { source.play(); this.map.once('render', () => setTimeout(() => source.pause(), 60)) }
  }

  /** Adds whatever is switched on. Called again after the colours of the map have changed. */
  draw(): void {
    const { map } = this
    if (this.gone || !map.getSource('way')) return
    if (!map.getSource('live-night')) {
      this.darken()
      map.addSource('live-night', { type: 'canvas', canvas: this.shade, animate: false, coordinates: [[-180, EDGE], [180, EDGE], [180, -EDGE], [-180, -EDGE]] })
      map.addLayer({ id: 'live-night', type: 'raster', source: 'live-night', paint: { 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 6, 1, 11, 0.35] } }, 'lit')
      map.addSource('live-path', { type: 'geojson', data: nothing })
      map.addLayer({ id: 'live-path', type: 'line', source: 'live-path', layout: { 'line-cap': 'round' }, paint: { 'line-color': css('--a'), 'line-width': 1.8, 'line-opacity': 0.75, 'line-dasharray': [1, 2] } }, 'way')
      map.addSource('live-quakes', { type: 'geojson', data: nothing })
      const radius = (more: number) => ['interpolate', ['exponential', 1.7], ['get', 'size'], 2.5, 2.5 + more, 5, 7 + more, 8, 26 + more] as never
      map.addLayer({ id: 'live-glow', type: 'circle', source: 'live-quakes', paint: { 'circle-radius': radius(7), 'circle-color': css('--h'), 'circle-opacity': 0.22, 'circle-blur': 0.8 } }, 'way')
      map.addLayer({ id: 'live-quakes', type: 'circle', source: 'live-quakes', paint: { 'circle-radius': radius(0), 'circle-color': css('--h'), 'circle-opacity': 0.6, 'circle-stroke-color': css('--h'), 'circle-stroke-width': 1.2 } }, 'way')
    }
    map.setLayoutProperty('live-night', 'visibility', this.on.has('night') ? 'visible' : 'none')
    if (this.on.has('night') && Date.now() - this.night > 60_000) this.darken()
    map.getSource<GeoJSONSource>('live-path')!.setData(this.on.has('station') && this.fixes.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: this.path() } } : nothing)
    map.getSource<GeoJSONSource>('live-quakes')!.setData(this.on.has('quakes') ? { type: 'FeatureCollection', features: this.quakes.toReversed().map((q) => ({ type: 'Feature', properties: { size: q.size, place: q.place, at: q.at, depth: q.depth }, geometry: { type: 'Point', coordinates: [q.lon, q.lat] } })) } : nothing)
    this.move()
    this.tell()
  }
  private path(): [number, number][] {
    const from = this.fixes[0]!.t, to = this.fixes.at(-1)!.t
    const points: [number, number][] = []
    for (let t = from; t <= to; t += 40) {
      const f = stationAt(this.fixes, t)
      if (!f) continue
      let lon = f.lon
      const before = points.at(-1)?.[0] ?? lon
      while (lon - before > 180) lon -= 360
      while (lon - before < -180) lon += 360
      points.push([lon, f.lat])
    }
    return points
  }
  private tell(): void {
    const parts: string[] = []
    const now = this.on.has('station') ? this.now() : null
    if (now) parts.push(`ISS: over ${this.over(now.lon, now.lat)}, ${Math.round(now.altitude)} km up, ${Math.round(now.speed).toLocaleString(locale())} km/h`)
    if (this.picked) parts.push(this.picked)
    else if (this.on.has('quakes') && this.quakes.length) parts.push(`${this.quakes.length} earthquakes in the last day. Strongest: ${this.quakes[0]!.size.toFixed(1)}, ${this.quakes[0]!.place}`)
    if (this.trouble && (this.on.has('station') || this.on.has('quakes'))) parts.push(this.trouble)
    const text = parts.join('. ')
    if (this.says.textContent !== text) this.says.textContent = text
    this.says.hidden = !text
  }
}
