import type { ExpressionSpecification, GeoJSONSource, LayerSpecification, Map as MapView } from 'maplibre-gl'
import { clampYear, partOf, thisYear, yearAt, yearText } from '../../shared/year'
import { el } from './dom'

/** What belongs to today, and would be wrong in another century. */
const TODAY = ['lit', 'lit-edge', 'border-far', 'border', 'region', 'small', 'rail', 'main', 'fast', 'buildings', 'street-names', 'sights', 'villages', 'towns', 'cities', 'states']
type Ring = [number, number][]
/** A point well inside the shape, where its name fits. */
function middle(ring: Ring): [number, number] {
  const every = Math.ceil(ring.length / 160)
  const points = ring.filter((_, i) => i % every === 0)
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1])
  const [w, e, s, n] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  let best: [number, number] = [(w + e) / 2, (s + n) / 2], room = -1
  for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) {
    const x = w + (e - w) * i / 10, y = s + (n - s) * j / 10
    let inside = false, near = Infinity
    for (let a = 0, b = points.length - 1; a < points.length; b = a++) {
      const [ax, ay] = points[a]!, [bx, by] = points[b]!
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)))
      near = Math.min(near, (x - ax - t * (bx - ax)) ** 2 + (y - ay - t * (by - ay)) ** 2)
    }
    if (inside && near > room) { room = near; best = [x, y] }
  }
  return best
}
const size = (ring: Ring): number => Math.abs(ring.reduce((sum, [x, y], i) => { const [a, b] = ring[(i + 1) % ring.length]!; return sum + x * b - a * y }, 0)) * Math.cos((ring[0]?.[1] ?? 0) * Math.PI / 180)

export interface PastLook { tiles: string; fills: string[]; line: string; text: string; halo: string }

/** The borders of another year, from OpenHistoricalMap, with a slider through time. */
export class Past {
  year: number | null = null
  readonly bar = el('div', { className: 'time' })
  private readonly label = el('b')
  private readonly slider = el('input', { type: 'range', min: '0', max: '1', step: '0.001', ariaLabel: 'Year' })
  private readonly says = el('small', { role: 'status' })
  private wait = 0
  private failed = false

  constructor(private readonly map: MapView, private readonly look: () => PastLook, private readonly touched: () => void) {
    this.slider.addEventListener('input', () => {
      this.touched()
      this.year = yearAt(Number(this.slider.value))
      this.label.textContent = yearText(this.year)
      // Every new year is worked out afresh, so a moving slider is given a moment.
      clearTimeout(this.wait)
      this.wait = window.setTimeout(() => this.draw(), 140)
    })
    map.on('sourcedata', (e) => { if (e.sourceId === 'past-borders' && this.year !== null) { if (e.tile) this.failed = false; this.tell() } })
    map.on('error', (e) => { if ('sourceId' in e && e.sourceId === 'past-borders') { this.failed = true; this.tell() } })
    map.on('idle', () => this.names())
    this.controls()
  }

  /** Goes to a year, or back to today with null. */
  go(year: number | null): void {
    this.year = year === null ? null : clampYear(year)
    clearTimeout(this.wait)
    this.controls()
    this.draw()
  }
  private step(by: number): void {
    this.touched()
    this.go((this.year ?? thisYear()) + by * 10)
  }
  private filter(): ExpressionSpecification {
    const at = (this.year ?? 0) + 0.5
    return ['all', ['==', ['get', 'admin_level'], 2], ['<=', ['coalesce', ['get', 'start_decdate'], -99999], at], ['>', ['coalesce', ['get', 'end_decdate'], 99999], at]]
  }

  private named = ''
  /** Puts each name on the largest part of its country that is loaded. */
  private names(): void {
    const { map } = this
    if (this.year === null || !map.getSource('past-names')) return
    const best = new Map<unknown, { name: string; area: number; ring: Ring; size: number }>()
    for (const { geometry, properties: p } of map.querySourceFeatures('past-borders', { sourceLayer: 'boundaries', filter: this.filter() })) {
      const name = String(p['name_en'] ?? p['name'] ?? '')
      if (!name || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) continue
      for (const polygon of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) {
        const ring = polygon[0] as Ring
        const now = size(ring)
        if (now > (best.get(name)?.size ?? 0)) best.set(name, { name, area: Number(p['area']) || 0, ring, size: now })
      }
    }
    const features = [...best.values()].map(({ name, area, ring }) => ({ type: 'Feature' as const, properties: { name, area }, geometry: { type: 'Point' as const, coordinates: middle(ring) } }))
    // New names make the map busy again, so the same ones are not set twice.
    const named = JSON.stringify(features)
    if (named === this.named) return
    this.named = named
    ;(map.getSource('past-names') as GeoJSONSource).setData({ type: 'FeatureCollection', features })
  }

  private controls(): void {
    const button = (text: string, name: string, run: () => void) => el('button', { type: 'button', ariaLabel: name, onclick: run }, text)
    this.bar.classList.toggle('on', this.year !== null)
    if (this.year === null) { this.bar.replaceChildren(button('Time travel', 'Time travel', () => { this.touched(); this.go(1914); if (this.map.getZoom() > 5) this.map.easeTo({ zoom: 3.4, pitch: 0, bearing: 0, duration: 1600 }) })); return }
    this.slider.value = String(partOf(this.year))
    this.label.textContent = yearText(this.year)
    this.bar.replaceChildren(el('div', {}, this.label, button('−10', 'Ten years back', () => this.step(-1)), button('+10', 'Ten years on', () => this.step(1)), button('Today', 'Back to today', () => { this.touched(); this.go(null) })), this.slider, this.says)
    this.tell()
  }
  private tell(): void {
    if (this.year === null) return
    const loading = !!this.map.getSource('past-borders') && !this.map.isSourceLoaded('past-borders')
    this.says.textContent = this.failed ? 'The old borders cannot be loaded right now.' : loading ? 'Loading the borders…' : this.year < 1200 ? 'From OpenHistoricalMap. Few borders from this time are recorded.' : 'From OpenHistoricalMap. Some borders are missing or uncertain.'
  }

  /** Also after a change of colours, which begins the map anew. */
  draw(): void {
    const { map, year } = this
    if (!map.getLayer('water')) return
    for (const id of TODAY) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', year === null ? 'visible' : 'none')
    if (year === null) {
      for (const id of ['past-names', 'past-line', 'past-fill']) if (map.getLayer(id)) map.removeLayer(id)
      for (const id of ['past-names', 'past-borders']) if (map.getSource(id)) map.removeSource(id)
      this.failed = false
      return
    }
    const filter = this.filter()
    if (map.getLayer('past-fill')) { for (const id of ['past-fill', 'past-line']) map.setFilter(id, filter); this.names(); this.tell(); return }
    const { tiles, fills, line, text, halo } = this.look()
    if (!map.getSource('past-borders')) map.addSource('past-borders', { type: 'vector', tiles: [tiles], minzoom: 0, maxzoom: 8 })
    this.named = ''
    if (!map.getSource('past-names')) map.addSource('past-names', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    const last = fills.length - 1
    const tone: ExpressionSpecification = ['match', ['%', ['abs', ['get', 'osm_id']], fills.length], ...fills.slice(0, last).flatMap((c, i) => [i, c]), fills[last]!] as unknown as ExpressionSpecification
    const layers: [LayerSpecification, string?][] = [
      [{ id: 'past-fill', type: 'fill', source: 'past-borders', 'source-layer': 'boundaries', filter, paint: { 'fill-color': tone, 'fill-opacity': 0.55 } }, 'water'],
      [{ id: 'past-line', type: 'line', source: 'past-borders', 'source-layer': 'boundaries', filter, paint: { 'line-color': line, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.7, 6, 1.8] } }, 'way'],
      [{ id: 'past-names', type: 'symbol', source: 'past-names', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 1, 11, 6, 18], 'text-max-width': 8, 'symbol-sort-key': ['-', 0, ['get', 'area']] }, paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.5 } }]
    ]
    for (const [layer, before] of layers) map.addLayer(layer, before)
    this.tell()
  }
}
