import { LngLatBounds, Map as MapView, Marker, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type LayerSpecification, type StyleSpecification } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { feature, mesh } from 'topojson-client'
import type { MapStop, MapStory } from '../../shared/types'
import { el } from './dom'
import { LiveLayer } from './live-layer'
import { seaAt, type LiveName } from '../../shared/live'
import { Past, type PastLook } from './past'
import { colour } from './theme'
import worldUrl from './world.json?url'

setWorkerUrl(new URL(workerUrl, location.href).href)

/** A custom scheme can have no origin of its own. */
const ORIGIN = location.origin === 'null' ? 'app://jarvis' : location.origin

type Point = [number, number]
type Polygon = Point[][]
interface Country { type: 'Feature'; id: number; properties: { name: string }; geometry: { type: 'Polygon'; coordinates: Polygon } | { type: 'MultiPolygon'; coordinates: Polygon[] } }

const LEG = 48
const FIRST_LOOK_MS = 3200
const STOP_MS = 6500
const TOLD_MS = 11_000

/** Mixes two theme colours. `part` is how much of the first. */
function mix(a: string, b: string, part: number): string {
  const [x, y] = [a, b].map((n) => colour(n).split(' ').map(Number))
  return `rgb(${x!.map((v, i) => Math.round(v * part + y![i]! * (1 - part))).join(',')})`
}
const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]

/** The whole world in JARVIS's own colours: a globe from far away, streets and buildings from near. */
function style(): StyleSpecification {
  const land = mix('--a', '--bg', 0.1)
  const sea = mix('--b', '--bg', 0.1)
  const near = mix('--a', '--bg', 0.32)
  const text = mix('--a', '--ink', 0.25)
  const places = (id: string, classes: string[], minzoom: number, size: [number, number, number, number], tone: string, bold = false): LayerSpecification => ({
    id, type: 'symbol', source: 'earth', 'source-layer': 'place', minzoom, filter: ['in', ['get', 'class'], ['literal', classes]],
    layout: { 'text-field': NAME, 'text-font': [bold ? 'Noto Sans Bold' : 'Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], ...size], 'text-max-width': 8, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] },
    paint: { 'text-color': tone, 'text-halo-color': land, 'text-halo-width': 1.4 }
  })
  const road = (id: string, classes: string[], minzoom: number, width: [number, number, number, number], tone: string): LayerSpecification => ({
    id, type: 'line', source: 'earth', 'source-layer': 'transportation', minzoom, filter: ['in', ['get', 'class'], ['literal', classes]],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': tone, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], ...width] }
  })
  return {
    version: 8,
    projection: { type: 'globe' },
    sky: { 'sky-color': colour('--bg').replace(/^(.*)$/, (c) => `rgb(${c.replaceAll(' ', ',')})`), 'horizon-color': near, 'fog-color': land, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 5, 0.5, 7, 0] },
    glyphs: `${ORIGIN}/map/f/{fontstack}/{range}.pbf`,
    sources: {
      earth: { type: 'vector', tiles: [`${ORIGIN}/map/t/{z}/{x}/{y}.pbf`], minzoom: 0, maxzoom: 14 },
      countries: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      borders: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      way: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      gone: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': land } },
      { id: 'land', type: 'fill', source: 'countries', layout: { visibility: 'none' }, paint: { 'fill-color': land } },
      { id: 'green', type: 'fill', source: 'earth', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass']]], paint: { 'fill-color': mix('--a', '--bg', 0.16), 'fill-opacity': 0.6 } },
      { id: 'ice', type: 'fill', source: 'earth', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'ice'], paint: { 'fill-color': near, 'fill-opacity': 0.5 } },
      { id: 'water', type: 'fill', source: 'earth', 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': sea } },
      { id: 'river', type: 'line', source: 'earth', 'source-layer': 'waterway', minzoom: 6, paint: { 'line-color': sea, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 14, 3] } },
      { id: 'lit', type: 'fill', source: 'countries', filter: ['==', ['id'], -1], paint: { 'fill-color': mix('--h', '--h', 1), 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.3, 6, 0.12, 9, 0] } },
      { id: 'lit-edge', type: 'line', source: 'countries', filter: ['==', ['id'], -1], paint: { 'line-color': mix('--h', '--h', 1), 'line-width': 1.6, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.9, 8, 0] } },
      { id: 'border-far', type: 'line', source: 'borders', maxzoom: 5, paint: { 'line-color': near, 'line-width': 0.9 } },
      { id: 'border', type: 'line', source: 'earth', 'source-layer': 'boundary', minzoom: 5, filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['!=', ['get', 'disputed'], 1]], paint: { 'line-color': mix('--a', '--bg', 0.5), 'line-width': 1.3 } },
      { id: 'region', type: 'line', source: 'earth', 'source-layer': 'boundary', minzoom: 5, filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': near, 'line-width': 0.7, 'line-dasharray': [3, 3] } },
      road('small', ['minor', 'service', 'track', 'path'], 12.5, [12.5, 0.4, 18, 9], mix('--a', '--bg', 0.2)),
      road('rail', ['rail', 'transit'], 11, [11, 0.5, 18, 2], mix('--dim', '--bg', 0.35)),
      road('main', ['primary', 'secondary', 'tertiary', 'trunk'], 7, [7, 0.4, 18, 16], mix('--a', '--bg', 0.32)),
      road('fast', ['motorway'], 5, [5, 0.5, 18, 18], mix('--a', '--bg', 0.5)),
      { id: 'buildings', type: 'fill-extrusion', source: 'earth', 'source-layer': 'building', minzoom: 13.5, paint: { 'fill-extrusion-color': mix('--a', '--bg', 0.28), 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.7 } },
      { id: 'way', type: 'line', source: 'way', layout: { 'line-cap': 'round' }, paint: { 'line-color': mix('--h', '--bg', 0.55), 'line-width': 1.6, 'line-dasharray': [1, 2.5] } },
      { id: 'gone-glow', type: 'line', source: 'gone', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': mix('--h', '--h', 1), 'line-width': 10, 'line-blur': 9, 'line-opacity': 0.55 } },
      { id: 'gone', type: 'line', source: 'gone', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': mix('--h', '--h', 1), 'line-width': 3 } },
      { id: 'street-names', type: 'symbol', source: 'earth', 'source-layer': 'transportation_name', minzoom: 13.5, layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: { 'text-color': mix('--dim', '--dim', 1), 'text-halo-color': land, 'text-halo-width': 1.4 } },
      { id: 'sights', type: 'symbol', source: 'earth', 'source-layer': 'poi', minzoom: 15, filter: ['<=', ['coalesce', ['get', 'rank'], 99], 4], layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-max-width': 8 }, paint: { 'text-color': mix('--dim', '--dim', 1), 'text-halo-color': land, 'text-halo-width': 1.2 } },
      places('villages', ['village', 'suburb', 'hamlet', 'neighbourhood'], 10, [10, 11, 15, 15], mix('--dim', '--dim', 1)),
      places('towns', ['town'], 7.5, [7, 11, 14, 18], mix('--dim', '--dim', 1)),
      places('cities', ['city'], 3.6, [3, 11, 12, 22], text),
      places('states', ['country'], 1.4, [1, 11, 6, 20], mix('--a', '--a', 1), true)
    ]
  }
}

const pastLook = (): PastLook => ({
  tiles: `${ORIGIN}/map/past/{z}/{x}/{y}.pbf`,
  fills: [mix('--a', '--bg', 0.34), mix('--b', '--bg', 0.42), mix('--h', '--bg', 0.3), mix('--a', '--b', 0.4), mix('--dim', '--bg', 0.3)], line: mix('--a', '--bg', 0.75), text: mix('--ink', '--ink', 1), halo: mix('--a', '--bg', 0.1)
})

const RAD = Math.PI / 180
/** The shortest way over the globe. Longitudes run on past 180 so that the line never jumps across the map. */
function arc([lon1, lat1]: Point, [lon2, lat2]: Point): Point[] {
  const vector = (lon: number, lat: number) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)]
  const a = vector(lon1, lat1)
  const b = vector(lon2, lat2)
  const angle = Math.acos(Math.max(-1, Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!)))
  if (angle < 1e-6 || Math.PI - angle < 1e-3) return [[lon1, lat1], [lon2, lat2]]
  let before = lon1
  return Array.from({ length: LEG + 1 }, (_, i): Point => {
    const t = i / LEG
    const p = Math.sin((1 - t) * angle) / Math.sin(angle)
    const q = Math.sin(t * angle) / Math.sin(angle)
    const [x, y, z] = a.map((v, k) => v * p + b[k]! * q)
    let lon = Math.atan2(y!, x!) / RAD
    while (lon - before > 180) lon -= 360
    while (lon - before < -180) lon += 360
    before = lon
    return [lon, Math.atan2(z!, Math.hypot(x!, y!)) / RAD]
  })
}

function inside([x, y]: Point, country: Country): boolean {
  const polygons = country.geometry.type === 'Polygon' ? [country.geometry.coordinates] : country.geometry.coordinates
  return polygons.some(([ring]) => {
    let hit = false
    for (let i = 0, j = ring!.length - 1; i < ring!.length; j = i++) {
      const [a, b] = ring![i]!
      const [c, d] = ring![j]!
      if ((b > y) !== (d > y) && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit
    }
    return hit
  })
}

const line = (coordinates: Point[]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates } })

/** Shows a story from place to place, and follows JARVIS while he tells it. */
export class Atlas {
  private readonly map: MapView
  private readonly panel = el('aside', { hidden: true })
  private readonly box = el('div', { className: 'globe' })
  private readonly note = el('p', { className: 'offline', hidden: true }, 'No connection: only the outlines of the countries are shown.')
  private readonly ready: Promise<void>
  private countries: Country[] = []
  private story: MapStory | null = null
  private pins: Marker[] = []
  private way: Point[] = []
  private at = -1
  private drawn = 0
  private timer = 0
  private spin = true
  private frame = 0
  private removed = false
  private readonly watch: MutationObserver
  private readonly past: Past
  private readonly now: LiveLayer

  /** `leave` is called when the user zooms out beyond the globe (true), or in beyond the ground. */
  constructor(root: HTMLElement, leave?: (out: boolean) => void) {
    root.append(this.box, this.panel, this.note, el('small', {}, '© OpenStreetMap, OpenMapTiles, OpenFreeMap. Search by Photon and Nominatim.'))
    const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1
    this.map = new MapView({ container: this.box, style: style(), center: [20, 25], zoom: 1.3, attributionControl: false, pixelRatio: Math.min(2, devicePixelRatio * zoom), maxPitch: 65, minZoom: 0, maxZoom: 20, fadeDuration: 150 })
    // White while the graphics driver restarts, so hide it. The map draws itself again.
    const canvas = this.map.getCanvas()
    canvas.addEventListener('webglcontextlost', () => { canvas.style.visibility = 'hidden' })
    canvas.addEventListener('webglcontextrestored', () => { canvas.style.visibility = '' })
    this.past = new Past(this.map, pastLook, () => this.pause())
    this.now = new LiveLayer(this.map, async (what) => { const r = await fetch(`${ORIGIN}/map/live/${what}`); if (!r.ok) throw new Error('offline'); return r.json() }, (lon, lat) => this.countries.find((c) => inside([lon, lat], c))?.properties.name ?? seaAt(lon, lat), () => this.pause())
    root.append(this.past.bar, this.now.bar)
    this.ready = new Promise((done) => { this.map.once('style.load', () => done()) })
    void this.ready.then(() => this.outlines())
    for (const event of ['mousedown', 'wheel', 'touchstart'] as const) this.map.on(event, () => this.pause())
    this.map.on('zoom', (e) => {
      if (!e.originalEvent || !leave || this.left) return
      const zoom = this.map.getZoom()
      if (zoom > 0.6 && zoom < 19.6) return
      this.left = true
      setTimeout(() => { if (!this.removed) leave(zoom < 10) })
    })
    let seen = false
    this.map.on('sourcedata', (e) => { if (e.sourceId === 'earth' && e.tile && this.map.isSourceLoaded('earth')) { if (!seen) this.offline(false); seen = true } })
    this.map.on('error', (e) => { if (!seen && 'sourceId' in e && e.sourceId === 'earth') this.offline(true); else if (!('sourceId' in e)) console.warn('map:', e.error.message) })
    // The colours follow the theme.
    this.watch = new MutationObserver(() => { this.map.setStyle(style(), { diff: false }); this.map.once('style.load', () => { void this.outlines().then(() => this.redraw()) }) })
    this.watch.observe(document.documentElement, { attributeFilter: ['data-t'] })
    this.turn()
  }

  private left = false
  remove(): void {
    this.removed = true
    clearTimeout(this.timer)
    cancelAnimationFrame(this.frame)
    this.watch.disconnect()
    this.now.remove()
    this.map.remove()
  }

  private offline(on: boolean): void {
    this.note.hidden = !on
    void this.ready.then(() => {
      if (this.removed) return
      this.map.setLayoutProperty('land', 'visibility', on ? 'visible' : 'none')
      this.map.setPaintProperty('ground', 'background-color', on ? mix('--b', '--bg', 0.1) : mix('--a', '--bg', 0.1))
    })
  }

  private async outlines(): Promise<void> {
    if (!this.countries.length) {
      const world = await (await fetch(worldUrl)).json()
      const { features } = feature(world, world.objects.countries) as unknown as { features: Country[] }
      this.countries = features.map((f, id) => ({ ...f, id }))
      this.borders = mesh(world, world.objects.countries, (a, b) => a !== b)
    }
    if (this.removed) return
    this.source('countries').setData({ type: 'FeatureCollection', features: this.countries })
    this.source('borders').setData({ type: 'Feature', properties: {}, geometry: this.borders! })
    this.light()
    this.now.draw()
  }
  private borders: ReturnType<typeof mesh> | null = null
  private source(id: string): GeoJSONSource { return this.map.getSource(id)! }

  /** Turns the globe slowly while nothing is shown. */
  private turn(): void {
    let before = performance.now()
    const step = (now: number) => {
      if (this.removed || !this.spin) return
      this.frame = requestAnimationFrame(step)
      const dt = Math.min(100, now - before)
      before = now
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const { lng, lat } = this.map.getCenter()
      this.map.jumpTo({ center: [lng + dt * 0.004, lat] })
    }
    this.frame = requestAnimationFrame(step)
  }

  show(story: MapStory): void {
    clearTimeout(this.timer)
    this.story = story
    this.at = -1
    this.drawn = 0
    for (const pin of this.pins) pin.remove()
    this.pins = []
    // Each story has its own time. Without one, it is today.
    void this.ready.then(() => { if (!this.removed && this.story === story) this.past.go(story.year ?? null) })
    if (!story.stops.length) { this.panel.hidden = true; return }
    this.spin = false
    this.pins = story.stops.map((stop, i) => {
      const pin = el('button', { type: 'button', className: 'pin', title: stop.full, onclick: (e) => { e.stopPropagation(); this.pause(); this.go(i) } }, el('i'), ...(story.stops.length > 1 ? [String(i + 1)] : []))
      return new Marker({ element: pin, opacityWhenCovered: '0.12' }).setLngLat([stop.lon, stop.lat]).addTo(this.map)
    })
    this.list(story)
    void this.ready.then(() => {
      if (this.removed || this.story !== story) return
      this.redraw()
      if (story.stops.length === 1) { this.go(0); return }
      this.all()
      this.timer = window.setTimeout(() => this.tour(0), FIRST_LOOK_MS)
    })
  }

  /** What happens on the Earth right now. */
  live(names: LiveName[]): void { void this.ready.then(() => { if (!this.removed) { this.pause(); this.past.go(null); this.now.show(names) } }) }

  private list(story: MapStory): void {
    const many = story.stops.length > 1
    const title = story.title || (many ? '' : story.stops[0]!.full)
    const play = el('button', { type: 'button', onclick: () => { if (this.timer) this.pause(); else this.tour(this.at + 1 < story.stops.length ? this.at + 1 : 0) } }, 'Stop')
    play.dataset.play = ''
    this.panel.hidden = false
    this.panel.replaceChildren(...(title ? [el('h3', {}, title)] : []),
      el('ol', {}, ...story.stops.map((s, i) => el('li', {}, el('button', { type: 'button', onclick: () => { this.pause(); this.go(i) } }, ...(many ? [el('em', {}, String(i + 1))] : []), el('span', {}, ...(s.when ? [el('time', {}, s.when)] : []), el('b', {}, s.name), ...(s.what ? [el('small', {}, s.what)] : s.full !== s.name && s.full !== title ? [el('small', {}, s.full)] : [])))))),
      ...(many ? [el('div', { className: 'bar' }, play, el('button', { type: 'button', onclick: () => { this.pause(); this.all() } }, 'Show all'))] : []))
  }

  private label(): void {
    const play = this.panel.querySelector('[data-play]')
    if (play) play.textContent = this.timer ? 'Stop' : 'Play'
  }
  private pause(): void {
    this.spin = false
    clearTimeout(this.timer)
    this.timer = 0
    this.label()
  }
  private tour(i: number, stay = STOP_MS): void {
    clearTimeout(this.timer)
    const { stops } = this.story!
    if (i >= stops.length) { this.timer = 0; this.label(); this.all(); this.trace(stops.length - 1); return }
    this.go(i)
    this.timer = window.setTimeout(() => this.tour(i + 1), stay)
    this.label()
  }

  /** Flies to the place JARVIS is talking about, unless the user has taken over. */
  heard(text: string): void {
    if (!this.story || !this.timer) return
    const said = ` ${text.toLowerCase()} `
    const named = this.story.stops.map((s) => said.indexOf(s.name.toLowerCase()))
    // A place still to come goes before one that was already shown.
    const next = named.findIndex((n, i) => n >= 0 && i > this.at)
    if (next >= 0) this.tour(next, TOLD_MS)
    else if (named[this.at]! >= 0) { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.tour(this.at + 1), TOLD_MS) }
  }

  private padding() { return { top: 70, bottom: 50, right: 50, left: this.panel.hidden ? 50 : this.panel.offsetWidth + 60 } }
  private all(): void {
    this.at = -1
    this.mark()
    const bounds = new LngLatBounds()
    const points = this.way.length ? this.way : this.story!.stops.map((s): Point => [s.lon, s.lat])
    for (const p of points) bounds.extend(p)
    if (bounds.getEast() - bounds.getWest() > 150) this.map.flyTo({ center: this.middle(), zoom: 1.4, pitch: 0, bearing: 0, duration: 2200, padding: this.padding() })
    else this.map.fitBounds(bounds, { padding: this.padding(), maxZoom: this.story!.year === undefined ? 12 : 5, pitch: 0, bearing: 0, duration: 2200 })
  }

  /** The point between all stops, on the side of the globe where most of them are. */
  private middle(): Point {
    let x = 0, y = 0
    for (const s of this.story!.stops) { x += Math.cos(s.lon * RAD) * Math.cos(s.lat * RAD); y += Math.sin(s.lon * RAD) * Math.cos(s.lat * RAD) }
    const { stops } = this.story!
    return [Math.atan2(y, x) / RAD, stops.reduce((n, s) => n + s.lat, 0) / stops.length / 1.5]
  }

  private go(i: number): void {
    const stop = this.story!.stops[i]!
    this.at = i
    this.mark()
    const view = this.camera(stop)
    this.map.flyTo({ ...view, padding: this.padding(), duration: 3200, curve: 1.5, essential: true })
    this.trace(i)
  }
  private camera(stop: MapStop) {
    const view = this.near(stop)
    // Old borders are about countries, not streets.
    return this.story?.year === undefined ? view : { ...view, zoom: Math.min(view.zoom, 4.5), pitch: 0, bearing: 0 }
  }
  private near(stop: MapStop) {
    const center: Point = [stop.lon, stop.lat]
    if (stop.box) {
      const [w, s, e, n] = stop.box
      // Countries with far islands would otherwise show half the globe.
      if (e - w > 60 || n - s > 45) return { center, zoom: 2.6, pitch: 0, bearing: 0 }
      const fit = this.map.cameraForBounds([[w, s], [e, n]], { maxZoom: 15, padding: this.padding() })
      if (fit) { const zoom = fit.zoom ?? 10; return { center: zoom > 13 ? center : fit.center ?? center, zoom, pitch: zoom > 13 ? 55 : 0, bearing: zoom > 13 ? -20 : 0 } }
    }
    return { center, zoom: 14.8, pitch: 55, bearing: -20 }
  }

  private mark(): void {
    this.pins.forEach((p, i) => p.getElement().classList.toggle('on', i === this.at))
    this.panel.querySelectorAll('li').forEach((li, i) => { li.classList.toggle('on', i === this.at); if (i === this.at) li.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) })
  }
  private redraw(): void {
    this.past.draw()
    const stops = this.story?.stops ?? []
    this.way = this.story?.connect ? stops.flatMap((s, i): Point[] => i ? arc([stops[i - 1]!.lon, stops[i - 1]!.lat], [s.lon, s.lat]).slice(i > 1 ? 1 : 0) : []) : []
    // Every leg starts where the last one ended, also past 180 degrees.
    for (let i = 1; i < this.way.length; i++) { while (this.way[i]![0] - this.way[i - 1]![0] > 180) this.way[i]![0] -= 360; while (this.way[i]![0] - this.way[i - 1]![0] < -180) this.way[i]![0] += 360 }
    this.source('way').setData(line(this.way.length ? this.way : [[0, 0], [0, 0]]))
    this.draw()
    this.light()
  }
  private draw(): void {
    const part = this.way.slice(0, Math.max(1, Math.round(this.drawn)))
    this.source('gone').setData(part.length > 1 ? line(part) : { type: 'FeatureCollection', features: [] })
  }
  /** Draws the way as far as this stop, at the pace of the flight. */
  private trace(stop: number): void {
    if (!this.way.length) return
    cancelAnimationFrame(this.frame)
    const from = this.drawn
    const to = stop / (this.story!.stops.length - 1) * (this.way.length - 1) + 1
    const start = performance.now()
    const step = (now: number) => {
      if (this.removed) return
      const t = Math.min(1, (now - start) / 3000)
      this.drawn = from + (to - from) * t * t * (3 - 2 * t)
      this.draw()
      if (t < 1) this.frame = requestAnimationFrame(step)
    }
    this.frame = requestAnimationFrame(step)
  }
  /** Highlights whole countries that are part of the story. */
  private light(): void {
    const stops = this.story?.stops.filter((s) => s.country) ?? []
    const ids = this.countries.filter((c) => stops.some((s) => inside([s.lon, s.lat], c))).map((c) => c.id)
    for (const layer of ['lit', 'lit-edge']) if (this.map.getLayer(layer)) this.map.setFilter(layer, ['in', ['id'], ['literal', ids.length ? ids : [-1]]])
  }
}
