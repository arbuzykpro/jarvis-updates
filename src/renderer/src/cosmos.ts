import { feature } from 'topojson-client'
import { SCALES, type Scale } from '../../shared/scale'
import worldUrl from './world.json?url'

type V = [number, number, number]
type Rgb = [number, number, number]
/** Position, colour and size in points on the screen, all in units of the cloud. */
type Dot = (p: V, c: Rgb, size: number, alpha?: number) => void
interface Cloud { size: number; at: () => V; from: number; to: number; build: (dot: Dot) => void | Promise<void>; buffer?: WebGLBuffer; count?: number; far?: boolean; solid?: boolean }
/** `kind`: 0 lit from the side, 1 shining, 2 with bands of cloud, 3 black. */
interface Ball { at: V; r: number; c: Rgb; kind: number; min: number; from: number; to: number }
interface Label { at: V; text: string; from: number; to: number }

const LY = 9.461e15
const AU = 1.496e11
const RAD = Math.PI / 180
const { log10, sin, cos, sqrt, PI, random, min, max, hypot } = Math
const clamp = (x: number) => max(0, min(1, x))
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k]
const dot3 = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V): V => mul(a, 1 / (hypot(...a) || 1))
const gauss = () => sqrt(-2 * Math.log(1 - random())) * cos(2 * PI * random())
const sphere = (): V => { const z = 2 * random() - 1, a = 2 * PI * random(), r = sqrt(1 - z * z); return [r * cos(a), r * sin(a), z] }
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

// --- Large things. The Sun is in the middle, and the plane of the Earth's orbit is flat. ---

/** A direction in the sky (right ascension and declination in degrees) and a distance in metres. */
function sky(ra: number, dec: number, distance: number): V {
  const x = cos(dec * RAD) * cos(ra * RAD), y = cos(dec * RAD) * sin(ra * RAD), z = sin(dec * RAD), tilt = 23.439 * RAD
  return [x * distance, (y * cos(tilt) + z * sin(tilt)) * distance, (z * cos(tilt) - y * sin(tilt)) * distance]
}
const GALACTIC_NORTH = unit(sky(192.86, 27.13, 1))
const CORE = sky(266.42, -28.94, 26_000 * LY)
const [GX, GY] = [unit(CORE), cross(GALACTIC_NORTH, unit(CORE))]

// Half the long axis (AU), eccentricity, inclination, mean longitude, perihelion, node and motion per century: JPL, for the year 2000.
const PLANETS: [string, number[], number, Rgb, number][] = [
  ['Mercury', [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 149472.67411175], 2.44e6, [0.66, 0.6, 0.55], 0],
  ['Venus', [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 58517.81538729], 6.052e6, [0.95, 0.8, 0.5], 2],
  ['Earth', [1.00000261, 0.01671123, 0, 100.46457166, 102.93768193, 0, 35999.37244981], 6.371e6, [0.13, 0.36, 0.78], 0],
  ['Mars', [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 19140.30268499], 3.39e6, [0.86, 0.38, 0.2], 0],
  ['Jupiter', [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, 3034.74612775], 6.991e7, [0.86, 0.68, 0.5], 2],
  ['Saturn', [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, 1222.49362201], 5.823e7, [0.9, 0.78, 0.54], 2],
  ['Uranus', [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503, 428.48202785], 2.536e7, [0.55, 0.86, 0.9], 0],
  ['Neptune', [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, 218.45945325], 2.462e7, [0.25, 0.42, 0.95], 0]
]
/** Where a planet is, or any other point of its orbit. */
function orbit([a, e, i, , peri, node]: number[], anomaly: number): V {
  let E = anomaly
  for (let n = 0; n < 6; n++) E -= (E - e! * sin(E) - anomaly) / (1 - e! * cos(E))
  const x = a! * AU * (cos(E) - e!), y = a! * AU * sqrt(1 - e! * e!) * sin(E)
  const w = (peri! - node!) * RAD, o = node! * RAD, t = i! * RAD
  const u = x * cos(w) - y * sin(w), v = x * sin(w) + y * cos(w)
  return [u * cos(o) - v * cos(t) * sin(o), u * sin(o) + v * cos(t) * cos(o), v * sin(t)]
}
const days = (Date.now() - Date.UTC(2000, 0, 1, 12)) / 86_400_000
const PLACE = new Map<string, V>(PLANETS.map(([name, el]) => [name, orbit(el, (((el[3]! - el[4]! + el[6]! * days / 36525) % 360) + 360) % 360 * RAD)]))
const SUN: V = [0, 0, 0]
const EARTH = PLACE.get('Earth')!
const MOON = add(EARTH, mul([cos((218.316 + 13.176396 * days) * RAD), sin((218.316 + 13.176396 * days) * RAD), 0.05], 3.844e8))
const ORBITS = PLANETS.map(([, el]) => ({ a: el[0]! * AU, line: Array.from({ length: 181 }, (_, i) => orbit(el, i * 2 * RAD)) }))

const STARS: [string, number, number, number, Rgb, number][] = [
  ['Alpha Centauri', 219.9, -60.83, 4.37, [1, 0.93, 0.75], 6], ["Barnard's Star", 269.45, 4.69, 5.96, [1, 0.5, 0.35], 3], ['Wolf 359', 164.12, 7.01, 7.86, [1, 0.45, 0.3], 3], ['Lalande 21185', 165.83, 35.97, 8.31, [1, 0.5, 0.35], 3], ['Sirius', 101.29, -16.72, 8.6, [0.75, 0.87, 1], 9],
  ['Ross 154', 282.46, -23.84, 9.7, [1, 0.45, 0.3], 3], ['Epsilon Eridani', 53.23, -9.46, 10.5, [1, 0.75, 0.5], 4], ['61 Cygni', 316.7, 38.7, 11.4, [1, 0.7, 0.45], 4], ['Procyon', 114.83, 5.22, 11.46, [1, 0.97, 0.9], 7], ['Epsilon Indi', 330.8, -56.8, 11.87, [1, 0.7, 0.45], 4],
  ['Tau Ceti', 26.02, -15.94, 11.9, [1, 0.88, 0.65], 5], ['Altair', 297.7, 8.87, 16.7, [0.9, 0.95, 1], 7], ['Vega', 279.23, 38.78, 25, [0.75, 0.87, 1], 9], ['Fomalhaut', 344.41, -29.62, 25.1, [0.85, 0.92, 1], 7]
]
const GALAXIES: [string, V, number][] = [['Andromeda', sky(10.68, 41.27, 2.5e6 * LY), 1.52e5], ['Triangulum', sky(23.46, 30.66, 2.73e6 * LY), 6e4], ['Large Magellanic Cloud', sky(80.9, -69.76, 1.6e5 * LY), 3.2e4], ['Small Magellanic Cloud', sky(13.2, -72.8, 2e5 * LY), 1.9e4]]

function spiral(dot: Dot, count: number, x: V, y: V, n: V, bright = 1): void {
  for (let i = 0; i < count; i++) {
    const place = (u: number, v: number, w: number): V => add(add(mul(x, u), y, v), n, w)
    const kind = random()
    if (kind < 0.24) {
      // The bulge with its bar.
      const r = Math.abs(gauss()) * 0.05
      const p = sphere()
      dot(place(p[0] * r * 1.9 + p[1] * r * 0.6, p[1] * r, p[2] * r * 0.7), blend([1, 0.86, 0.62], [1, 0.7, 0.42], random()), 1.1 + random(), 0.5 * bright)
      continue
    }
    const r = 0.07 + 0.43 * random() ** 0.75
    const arm = Math.floor(random() * 4) * PI / 2
    const loose = kind > 0.8
    const a = loose ? random() * 2 * PI : -arm - Math.log(r / 0.07) / Math.tan(13 * RAD) + gauss() * 0.17
    const young = !loose && random() < 0.05
    dot(place(r * cos(a), r * sin(a), gauss() * 0.006), young ? [1, 0.42, 0.62] : blend([0.55, 0.72, 1], [1, 0.9, 0.78], loose ? 0.8 : random() * 0.7), young ? 2.4 : 0.8 + random() * 1.1, (loose ? 0.28 : 0.55) * bright)
  }
}

// --- Small things. The pupil of the person's eye is in the middle. ---

const EYE: V = [0.1, 0.032, 0.76]
function body(dot: Dot): void {
  // Each part is a rounded tube: from, to, and how thick at both ends, in metres from the middle of the body.
  const parts: [V, V, number, number, number][] = [
    [[0, 0, 0.72], [0.012, 0, 0.8], 0.083, 0.088, 1900], [[-0.01, 0, 0.55], [0, 0, 0.68], 0.056, 0.052, 350], [[0, -0.13, 0.49], [0, 0.13, 0.49], 0.075, 0.075, 1100], [[0, 0, 0.42], [0, 0, 0.18], 0.15, 0.118, 2300], [[0, -0.045, 0.06], [0, 0.045, 0.06], 0.125, 0.125, 1200]
  ]
  for (const s of [-1, 1]) parts.push([[0, s * 0.2, 0.49], [-0.01, s * 0.265, 0.2], 0.048, 0.038, 620], [[-0.01, s * 0.265, 0.2], [0.05, s * 0.29, -0.06], 0.037, 0.026, 520], [[0.05, s * 0.29, -0.06], [0.075, s * 0.292, -0.17], 0.034, 0.018, 300], [[0, s * 0.09, 0], [0.01, s * 0.1, -0.4], 0.083, 0.053, 1000], [[0.01, s * 0.1, -0.4], [-0.02, s * 0.105, -0.8], 0.052, 0.034, 800], [[-0.03, s * 0.105, -0.84], [0.13, s * 0.12, -0.85], 0.034, 0.026, 330])
  for (const [a, b, r1, r2, n] of parts) for (let i = 0; i < n; i++) {
    const t = random(), q = sphere(), r = r1 + (r2 - r1) * t
    const p = add(add(a, add(b, a, -1), t), q, r)
    dot(add(p, EYE, -1), blend([0.3, 0.85, 1], [0.2, 0.45, 1], random()), 1.1 + random() * 0.8, 0.5)
  }
  for (const s of [-1, 1]) for (let i = 0; i < 60; i++) { const q = sphere(); dot(add(add([EYE[0], s * EYE[1], EYE[2]], q, 0.008), EYE, -1), [1, 1, 1], 1.4, 0.8) }
}
const VIRUS = 1e-7
const ATOM = 7.5e-11
/** Twelve balls that touch: six protons and six neutrons. */
const NUCLEONS = (() => {
  const all = Array.from({ length: 12 }, (_, i): V => { const z = 1 - (2 * i + 1) / 12, a = i * 2.4; return mul([sqrt(1 - z * z) * cos(a), sqrt(1 - z * z) * sin(a), z], 2.6) })
  for (let n = 0; n < 300; n++) for (let i = 0; i < 12; i++) {
    let p = mul(all[i]!, 0.985)
    for (let j = 0; j < 12; j++) if (i !== j) { const d = add(p, all[j]!, -1), l = hypot(...d); if (l < 1.75) p = add(p, d, (1.75 - l) / l / 2) }
    all[i] = p
  }
  return all
})()

const CLOUDS: Cloud[] = [
  // The stars behind everything in space.
  { size: 1, at: () => [0, 0, 0], from: 6, to: 19.4, far: true, build: (dot) => { for (let i = 0; i < 2600; i++) dot(mul(sphere(), 1.5), blend([0.7, 0.82, 1], [1, 0.9, 0.75], random()), 0.7 + random() ** 6 * 2.4, 0.25 + random() * 0.45) } },
  { size: 8.8e26, at: () => [0, 0, 0], from: 24.4, to: 29, build: (dot) => {
    // Galaxies lie along threads between empty bubbles.
    const nodes = Array.from({ length: 170 }, () => mul(sphere(), 0.5 * random() ** (1 / 3)))
    for (const a of nodes) for (const b of nodes.filter((n) => n !== a).toSorted((p, q) => hypot(...add(p, a, -1)) - hypot(...add(q, a, -1))).slice(0, 3)) for (let i = 0; i < 26; i++) {
      const t = random() ** 1.5, p = add(add(a, add(b, a, -1), t), [gauss(), gauss(), gauss()], 0.004 + 0.007 * (1 - Math.abs(t - 0.5)))
      dot(p, blend([0.62, 0.5, 1], [1, 0.75, 0.5], random() * (1 - t)), 0.8 + random() * (1 - t) * 1.5, 0.5)
    }
  } },
  { size: 1e5 * LY, at: () => CORE, from: 19.2, to: 24.4, build: (dot) => spiral(dot, 34_000, GX, GY, GALACTIC_NORTH) },
  ...GALAXIES.map(([, at, ly], i): Cloud => ({ size: ly * LY, at: () => at, from: 20.8, to: 24.4, build: (dot) => {
    if (i > 1) { for (let n = 0; n < 1800; n++) dot([gauss() * 0.2, gauss() * 0.13, gauss() * 0.13], blend([0.6, 0.75, 1], [1, 0.8, 0.85], random()), 0.9 + random(), 0.5); return }
    const n = unit([0.5 - i, 0.45, 0.75]), x = unit(cross(n, [0, 0, 1]))
    spiral(dot, 7000, x, cross(n, x), n, 1.2)
  } })),
  { size: 1.1e11, at: () => CORE, from: 10, to: 13, build: (dot) => {
    for (let i = 0; i < 15_000; i++) { const r = 0.31 + 0.62 * random() ** 1.6, a = random() * 2 * PI, t = (r - 0.31) / 0.62; dot(add(add(mul(GX, r * cos(a)), GY, r * sin(a)), GALACTIC_NORTH, gauss() * 0.012 * (0.4 + t)), blend([1, 0.9, 0.7], [1, 0.32, 0.08], t ** 0.6), 1 + random() * 1.2, 0.55 * (1 - t * 0.8) * (1 + 0.6 * sin(a))) }
    // Light from behind it, bent around the black hole.
    for (let i = 0; i < 2600; i++) { const p = sphere(), r = 0.305 + Math.abs(gauss()) * 0.012; dot(mul(unit([p[0], p[1], p[2]]), r), [1, 0.72, 0.42], 1, 0.1) }
  } },
  { size: 2.7e8, at: () => PLACE.get('Saturn')!, from: 6, to: 9.6, build: (dot) => {
    const n = unit([0.08, 0.46, 0.88]), x = unit(cross(n, [1, 0, 0])), y = cross(n, x)
    for (let i = 0; i < 17_000; i++) { const r = 0.275 + 0.23 * random(); if ((r > 0.434 && r < 0.451) || (r < 0.335 && random() < 0.65)) continue; const a = random() * 2 * PI; dot(add(mul(x, r * cos(a)), y, r * sin(a)), blend([0.95, 0.85, 0.66], [0.6, 0.52, 0.42], 0.5 + 0.5 * sin(r * 260)), 1.1, 0.4) }
  } },
  // The land of the Earth, from the same outlines as on the map.
  { size: 2 * 6.371e6, at: () => EARTH, from: 6, to: 8.9, solid: true, build: async (dot) => {
    const world = await (await fetch(worldUrl)).json()
    const { features } = feature(world, world.objects.countries) as unknown as { features: { geometry: { type: string; coordinates: any } }[] }
    const sheet = Object.assign(document.createElement('canvas'), { width: 1080, height: 540 })
    const c = sheet.getContext('2d', { willReadFrequently: true })!
    c.beginPath()
    for (const { geometry: g } of features) for (const polygon of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) for (const ring of polygon) { ring.forEach(([lon, lat]: number[], i: number) => c[i ? 'lineTo' : 'moveTo']((lon! + 180) * 3, (90 - lat!) * 3)); c.closePath() }
    c.fill('evenodd')
    const { data } = c.getImageData(0, 0, 1080, 540)
    for (let i = 0; i < 34_000; i++) {
      const z = 1 - (2 * i + 1) / 34_000, a = i * 2.399963, lon = ((a / RAD) % 360 + 360) % 360, lat = Math.asin(z) / RAD, r = sqrt(1 - z * z) * 0.503
      if (!data[(min(539, Math.floor((90 - lat) * 3)) * 1080 + Math.floor(((lon + 180) % 360) * 3)) * 4 + 3]) continue
      const p: V = [r * cos(a), r * sin(a), z * 0.503], tilt = 23.439 * RAD
      dot([p[0], p[1] * cos(tilt) + p[2] * sin(tilt), p[2] * cos(tilt) - p[1] * sin(tilt)], Math.abs(lat) > 68 ? [0.95, 0.98, 1] : Math.abs(lat) > 14 && Math.abs(lat) < 31 ? [0.82, 0.74, 0.46] : [0.35, 0.78, 0.42], 1.9, 0.85)
    }
  } },

  { size: 1, at: () => [0, 0, 0], from: -1.5, to: 1.2, build: body },
  { size: 0.012, at: () => [0, 0, 0], from: -3.9, to: -0.6, build: (dot) => {
    for (let f = 0; f < 420; f++) {
      const a = (f + random() * 0.8) / 420 * 2 * PI, wave = random() * 6, c = random()
      for (let i = 0; i < 38; i++) { const t = random(), r = 0.165 + 0.325 * t, b = a + sin(t * 7 + wave) * 0.014; dot([-0.03 * t, r * cos(b), r * sin(b)], blend(blend([1, 0.68, 0.25], [0.25, 0.75, 0.95], smooth(0.12, 0.45, t)), [0.05, 0.15, 0.4], smooth(0.75, 1, t)), 0.9 + random() * 1.1, 0.25 + 0.5 * c) }
    }
  } },
  { size: 4e-5, at: () => [0, 0, 0], from: -5.7, to: -3.3, build: (dot) => {
    for (let n = 0; n < 30; n++) {
      const at = n ? mul(sphere(), 0.17 + 0.42 * random()) : [0.02, 0, 0] as V, up = n ? sphere() : unit([0.8, 0.3, 0.5]), x = unit(cross(up, [0.3, 0.9, 0.1])), y = cross(up, x)
      for (let i = 0; i < 700; i++) { const r = sqrt(random()), a = random() * 2 * PI, h = 0.5 * sqrt(1 - r * r) * (0.207 + 2.003 * r * r - 1.123 * r ** 4) * (random() < 0.5 ? 1 : -1); dot(add(add(add(at, x, 0.094 * r * cos(a)), y, 0.094 * r * sin(a)), up, 0.094 * h), blend([0.75, 0.05, 0.08], [1, 0.35, 0.25], r * r * random()), 1.5, 0.42) }
    }
  } },
  { size: VIRUS, at: () => [0, 0, 0], from: -7.7, to: -5.8, build: (dot) => {
    for (let i = 0; i < 6000; i++) dot(mul(sphere(), 0.4 + gauss() * 0.004), blend([0.3, 0.6, 0.75], [0.5, 0.8, 0.9], random()), 1.3, 0.4)
    for (let s = 0; s < 74; s++) { const z = 1 - (2 * s + 1) / 74, a = s * 2.399963, n: V = [sqrt(1 - z * z) * cos(a), sqrt(1 - z * z) * sin(a), z]; for (let i = 0; i < 90; i++) { const top = random() < 0.65; dot(top ? add(mul(n, 0.5), sphere(), 0.026) : mul(n, 0.4 + 0.1 * random()), top ? [1, 0.32, 0.3] : [1, 0.6, 0.45], 1.2, 0.5) } }
  } },
  { size: 4 * ATOM, at: () => [0, 0, 0], from: -13, to: -9.3, build: (dot) => {
    const lobes: V[] = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map((v) => unit(v as V))
    for (let i = 0; i < 17_000; i++) { if (i < 2600) { dot(mul(sphere(), -Math.log(1 - random() * 0.98) * 0.012), [1, 0.85, 0.6], 1.2, 0.5); continue } const l = lobes[i % 4]!; dot(add(mul(l, 0.11 + 0.035 * gauss()), [gauss(), gauss(), gauss()], 0.052), blend([0.25, 0.8, 1], [0.62, 0.4, 1], random()), 1.1, 0.34) }
  } },
  { size: 1.7e-15, at: () => [0, 0, 0], from: -16, to: -14.25, build: (dot) => {
    for (let i = 0; i < 5200; i++) dot(mul(sphere(), 0.5 * random() ** 0.4), blend([0.5, 0.6, 1], [1, 0.6, 0.8], random()), 1.1, 0.17)
    QUARKS.forEach(([p], i) => { const [q] = QUARKS[(i + 1) % 3]!; for (let n = 0; n < 900; n++) { const t = n / 900, side = cross(unit(add(q, p, -1)), [1, 0, 0]); dot(add(add(p, add(q, p, -1), t), add(mul(side, cos(t * 60)), [1, 0, 0], sin(t * 60)), 0.028 * sin(t * PI)), [1, 0.92, 0.6], 1.3, 0.55) } })
  } }
]
const QUARKS: [V, Rgb][] = [[[0.02, 0.22, -0.13], [1, 0.25, 0.25]], [[0.02, -0.22, -0.13], [0.25, 0.9, 0.4]], [[0.02, 0, 0.25], [0.3, 0.5, 1]]]

const BALLS: Ball[] = [
  { at: SUN, r: 6.957e8, c: [1, 0.78, 0.36], kind: 1, min: 5, from: 7, to: 19 },
  ...PLANETS.map(([name, , r, c, kind]): Ball => ({ at: PLACE.get(name)!, r, c, kind, min: 2.6, from: 6, to: 13.9 })),
  { at: MOON, r: 1.737e6, c: [0.72, 0.72, 0.74], kind: 0, min: 1.8, from: 6, to: 9.8 },
  { at: CORE, r: 1.27e10, c: [0, 0, 0], kind: 3, min: 0, from: 10, to: 13 },
  ...STARS.map(([, ra, dec, ly, c, size]): Ball => ({ at: sky(ra, dec, ly * LY), r: 0, c, kind: 1, min: size * 0.62, from: 16.4, to: 18.9 })),
  ...DNA(),
  { at: [0, 0, 0], r: 7.3e-11, c: [1, 0.2, 0.2], kind: 0, min: 0, from: -9.36, to: -8.55 },
  ...[-1, 1].map((s): Ball => ({ at: [0, s * 7.57e-11, -5.87e-11], r: 5.3e-11, c: [0.92, 0.95, 1], kind: 0, min: 0, from: -9.36, to: -8.55 })),
  { at: [0, 0, 0], r: 0, c: [1, 0.8, 0.5], kind: 1, min: 2.2, from: -13, to: -9.4 },
  ...NUCLEONS.map((p, i): Ball => ({ at: mul(p, 8.5e-16), r: 8.6e-16, c: i % 2 ? [1, 0.32, 0.26] : [0.5, 0.6, 0.75], kind: 0, min: 0, from: -14.5, to: -12.6 })),
  ...QUARKS.map(([p, c]): Ball => ({ at: mul(p, 1.7e-15), r: 1.15e-16, c, kind: 1, min: 0, from: -16, to: -14.3 }))
]
/** The double helix with its real measures: 2 nanometres wide, one turn in 10.5 steps of 0.34 nanometres. */
function DNA(): Ball[] {
  const pairs: [Rgb, Rgb][] = [[[0.3, 0.9, 0.55], [1, 0.45, 0.4]], [[1, 0.8, 0.3], [0.4, 0.6, 1]], [[1, 0.45, 0.4], [0.3, 0.9, 0.55]], [[0.4, 0.6, 1], [1, 0.8, 0.3]]]
  return Array.from({ length: 58 }, (_, i) => {
    const a = i / 10.5 * 2 * PI, z = (i - 28.5) * 3.4e-10, [p, q] = pairs[(i * 7 + (i >> 2)) % 4]!, wide = a + 2.4
    const at = (angle: number, r: number): V => [r * cos(angle), r * sin(angle), z]
    const ball = (p: V, r: number, c: Rgb): Ball => ({ at: p, r, c, kind: 0, min: 0, from: -8.85, to: -7.3 })
    return [ball(at(a, 9.4e-10), 2e-10, [0.35, 0.8, 1]), ball(at(wide, 9.4e-10), 2e-10, [0.35, 0.8, 1]), ...[0.68, 0.42, 0.17].flatMap((k) => [ball(add(mul(at(a, 1e-9), k), [0, 0, z], 1 - k), 1.45e-10, p), ball(add(mul(at(wide, 1e-9), k), [0, 0, z], 1 - k), 1.45e-10, q)])]
  }).flat()
}

const LABELS: Label[] = [
  { at: [0, 0, 0], text: 'You are here', from: 25.6, to: 29 },
  { at: CORE, text: 'Milky Way', from: 21.7, to: 24.3 }, ...GALAXIES.map(([text, at], i): Label => ({ at, text, from: i > 1 ? 21 : 21.8, to: i > 1 ? 21.9 : 24.3 })),
  { at: [0, 0, 0], text: 'The Sun, and us', from: 19.6, to: 21.7 }, { at: CORE, text: 'Sagittarius A*', from: 19.6, to: 21.7 },
  { at: SUN, text: 'Sun', from: 9.6, to: 18.9 }, ...STARS.map(([text, ra, dec, ly]): Label => ({ at: sky(ra, dec, ly * LY), text, from: 16.6, to: 18.4 })),
  ...PLANETS.map(([text, el]): Label => ({ at: PLACE.get(text)!, text, from: 8.4, to: log10(el[0]! * AU) + 1.25 })), { at: MOON, text: 'Moon', from: 7.4, to: 9.7 },
  { at: [0, 0, 0], text: 'Oxygen', from: -9.36, to: -8.8 }, ...[-1, 1].map((s): Label => ({ at: [0, s * 7.57e-11, -5.87e-11], text: 'Hydrogen', from: -9.36, to: -8.8 })),
  { at: [0, 0, 0], text: 'Nucleus', from: -12.4, to: -9.45 }, { at: mul(NUCLEONS[1]!, 8.5e-16), text: 'Proton', from: -14.4, to: -13.2 }, { at: mul(NUCLEONS[2]!, 8.5e-16), text: 'Neutron', from: -14.4, to: -13.2 },
  ...QUARKS.map(([p], i): Label => ({ at: mul(p, 1.7e-15), text: ['Up quark', 'Up quark', 'Down quark'][i]!, from: -16, to: -14.35 }))
]
/** What the view turns to, and the widest view of it. */
const FOCUS: Record<string, V> = { blackhole: CORE, sun: SUN, moon: MOON, ...Object.fromEntries(PLANETS.map(([name]) => [name.toLowerCase(), PLACE.get(name)!])) }

const DOTS = `attribute vec3 p;attribute vec4 c;attribute float s;uniform mat3 m;uniform vec3 o;uniform vec4 v;uniform vec2 w;varying vec4 k;
void main(){vec3 q=m*(o+p*v.x);float f=1.8/(1.8-q.z);gl_Position=vec4(q.xy*f*w,clamp(-q.z*.5,-.99,.99),1.);if(q.z>1.6)gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=s*v.y*clamp(f,.5,3.);k=vec4(c.rgb,c.a*v.z*smoothstep(1.55,1.1,q.z)*(v.w>.5?step(.06,(m*p).z):1.));}`
const GLOW = `precision mediump float;varying vec4 k;void main(){float d=length(gl_PointCoord-.5)*2.;float a=smoothstep(1.,.15,d);gl_FragColor=vec4(k.rgb*k.a*a,k.a*a);}`
const BALL = `attribute vec3 p;attribute vec2 q;attribute float r;attribute vec4 c;attribute vec4 l;uniform vec2 w;varying vec2 u;varying vec4 k;varying vec4 g;
void main(){float f=1.8/(1.8-p.z);float e=l.w==1.?3.2:l.w==3.?1.1:1.;gl_Position=vec4((p.xy+q*r*e)*f*w,clamp(-p.z*.5,-.99,.99),1.);if(p.z>1.6)gl_Position=vec4(2.,2.,2.,1.);u=q*e;k=c;g=l;}`
const SHADE = `precision mediump float;varying vec2 u;varying vec4 k;varying vec4 g;
void main(){float d=length(u);
if(g.w==1.){float a=smoothstep(1.,.86,d);float h=pow(max(0.,1.-d/3.2),2.6)*.75;vec3 s=mix(k.rgb,vec3(1.,.98,.92),clamp(1.15-d,0.,1.)*.8);gl_FragColor=vec4((s*a+k.rgb*h*(1.-a))*k.a,(a+h*(1.-a)*.35)*k.a);return;}
if(d>1.){if(g.w==3.&&d<1.1){float h=(1.1-d)*8.;gl_FragColor=vec4(vec3(1.,.7,.4)*h*k.a,0.);return;}discard;}
if(g.w==3.){gl_FragColor=vec4(0.,0.,0.,k.a);return;}
vec3 n=vec3(u,sqrt(1.-d*d));float b=max(0.,dot(n,normalize(g.xyz)));vec3 s=k.rgb;
if(g.w==2.){float y=n.y+n.x*.12;s*=.86+.13*sin(y*17.)+.07*sin(y*41.+1.);}
float e=smoothstep(1.,.975,d);s=s*(.13+1.*b)+k.rgb*pow(1.-n.z,3.)*.35*(b+.15)+vec3(1.)*pow(max(0.,dot(n,normalize(normalize(g.xyz)+vec3(0.,0.,1.)))),26.)*.2;
gl_FragColor=vec4(s*k.a*e,k.a*e);}`

/** Flies through everything between the whole universe and a quark. Real places and sizes, drawn as points of light. */
export class Cosmos {
  private gl: WebGLRenderingContext | null = null
  private programs: { dots: WebGLProgram; ball: WebGLProgram } | null = null
  private balls: WebGLBuffer | null = null
  private readonly canvas = document.createElement('canvas')
  private readonly over = document.createElement('canvas')
  private readonly c: CanvasRenderingContext2D
  private w = 1; private h = 1; private dpr = 1
  /** How wide the view is: the power of ten in metres. */
  private zoom = 7.4
  private focus: V = EARTH
  private at = 'earth'
  private yaw = 0.6; private pitch = 0.5; private t = 0
  private fly: { from: number; to: number; start: number; ms: number; pitch: [number, number]; yaw: [number, number]; jump: boolean } | null = null
  private frame = 0
  private before = performance.now()
  private readonly fingers = new Map<number, { x: number; y: number }>()
  private readonly size: ResizeObserver
  private removed = false

  /** `onEarth` is called when the user comes close to the ground, from above (true) or from below. */
  constructor(private readonly root: HTMLElement, private readonly on: { stop: (scale: Scale) => void; touched: () => void; earth: (above: boolean) => void }) {
    root.append(this.canvas, this.over)
    this.c = this.over.getContext('2d')!
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gl = null; this.canvas.style.visibility = 'hidden' })
    this.canvas.addEventListener('webglcontextrestored', () => { for (const cloud of CLOUDS) this.made.delete(cloud); this.setup() })
    this.setup()
    this.size = new ResizeObserver(() => this.resize())
    this.size.observe(root)
    this.resize()
    root.addEventListener('wheel', this.wheel, { passive: false })
    root.addEventListener('pointerdown', this.down)
    root.addEventListener('pointermove', this.move)
    for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) root.addEventListener(end, this.up)
    this.frame = requestAnimationFrame(this.draw)
  }
  remove(): void {
    this.removed = true
    cancelAnimationFrame(this.frame)
    this.size.disconnect()
    this.root.removeEventListener('wheel', this.wheel)
    this.root.removeEventListener('pointerdown', this.down)
    this.root.removeEventListener('pointermove', this.move)
    for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) this.root.removeEventListener(end, this.up)
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext()
    this.canvas.remove()
    this.over.remove()
  }
  /** False when this device cannot draw it. */
  get works(): boolean { return this.gl !== null }
  /** The width of the view in metres. */
  get width(): number { return 10 ** this.zoom }

  private resize(): void {
    this.w = max(1, this.root.clientWidth); this.h = max(1, this.root.clientHeight)
    this.dpr = min(2, devicePixelRatio)
    for (const canvas of [this.canvas, this.over]) { canvas.width = Math.round(this.w * this.dpr); canvas.height = Math.round(this.h * this.dpr) }
  }
  private setup(): void {
    const gl = this.canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false })
    if (!gl) return
    const make = (vertex: string, fragment: string) => {
      const program = gl.createProgram()!
      for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) { const shader = gl.createShader(kind)!; gl.shaderSource(shader, source); gl.compileShader(shader); if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error('cosmos:', gl.getShaderInfoLog(shader)); gl.attachShader(program, shader) }
      gl.linkProgram(program)
      return program
    }
    this.programs = { dots: make(DOTS, GLOW), ball: make(BALL, SHADE) }
    this.balls = gl.createBuffer()
    this.gl = gl
    this.canvas.style.visibility = ''
  }

  // --- Moving ---

  /** Jumps to a width without flying, for the change from the map. */
  put(id: string, zoom?: number): void {
    const s = SCALES.find((x) => x.id === id)!
    this.turn(id)
    this.fly = null
    this.zoom = zoom ?? log10(s.width)
    this.pitch = tilt(id)
    this.yaw = side(id)
    this.on.stop(s)
  }
  go(id: string): void {
    const s = SCALES.find((x) => x.id === id)!
    this.on.stop(s)
    const to = log10(s.width)
    // From one planet to another the way leads out and in again.
    const old = this.focus, next = this.goal(id)
    const apart = this.zoom > 0.9 && to > 0.9 && next !== old ? hypot(...add(next, old, -1)) : 0
    const top = apart ? log10(apart) + 0.6 : 0
    if (apart && this.zoom < top - 0.3 && to < top - 0.3) {
      this.start(top, id, 1500)
      this.after = id
      return
    }
    this.turn(id)
    this.start(to, id)
  }
  private after = ''
  /** What a stop is about. Whatever is not one body leaves the view where it is, except beside the far black hole. */
  private goal(id: string): V { const { width } = SCALES.find((s) => s.id === id)!; return FOCUS[id] ?? (width < 8 || (this.focus === CORE && width < 1e19) ? EARTH : this.focus) }
  private turn(id: string): void { this.at = id; this.after = ''; this.focus = this.zoom < 0.9 && !(id in FOCUS) ? EARTH : this.goal(id) }
  private start(to: number, id: string, least = 1800): void {
    // The way between the ground and a person belongs to the map, so it is skipped here.
    const jump = this.zoom > 0.9 !== to > 0.9
    if (!this.fly) this.yaw += this.zoom < 0.9 ? sin(this.t * 0.45) * 0.4 : this.t * 0.025
    this.t = 0
    const way = Math.abs(to - this.zoom) - (jump ? 5.8 : 0)
    const near = (target: number) => target + Math.round((this.yaw - target) / (2 * PI)) * 2 * PI
    this.fly = { from: this.zoom, to, start: performance.now(), ms: matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : max(least, min(6500, way * 460)), pitch: [this.pitch, tilt(id)], yaw: [this.yaw, near(side(id))], jump }
  }
  private step(now: number, dt: number): void {
    this.t += dt
    const f = this.fly
    if (!f) return
    const x = clamp((now - f.start) / f.ms), t = x * x * (3 - 2 * x)
    if (f.jump) {
      const down = f.to < f.from, a = down ? f.from - 6.7 : 1 - f.from, b = down ? 0.9 - f.to : f.to - 6.7, gone = max(0, a) + max(0, b)
      const done = t * gone, sign = down ? -1 : 1
      this.zoom = done < a ? f.from + sign * done : (down ? 0.9 : 6.7) + sign * (done - max(0, a))
    } else this.zoom = f.from + (f.to - f.from) * t
    this.pitch = f.pitch[0] + (f.pitch[1] - f.pitch[0]) * t
    this.yaw = f.yaw[0] + (f.yaw[1] - f.yaw[0]) * t
    if (x < 1) return
    this.fly = null
    this.t = 0
    if (this.after) { const id = this.after; this.turn(id); this.start(log10(SCALES.find((s) => s.id === id)!.width), id) }
  }
  private by(change: number): void {
    this.touch()
    const micro = this.zoom < 0.9
    this.zoom += change
    if (micro) { if (this.zoom > 0.75) { this.zoom = 0.75; this.on.earth(false); return } this.zoom = max(-14.8, this.zoom) }
    else {
      const ball = BALLS.find((b) => b.at === this.focus && b.r)
      const least = log10((ball?.r ?? 6.4e6) * 2.3)
      this.zoom = min(27.4, this.zoom)
      if (this.zoom < least) { this.zoom = least; if (this.focus === EARTH && change < 0) { this.on.earth(true); return } }
    }
    this.name()
  }
  /** Names what the user has zoomed to. */
  private name(): void {
    const micro = this.zoom < 0.9
    const own = Object.keys(FOCUS).find((id) => FOCUS[id] === this.focus)
    const near = SCALES.filter((s) => (log10(s.width) < 0.9) === micro && (!(s.id in FOCUS) || s.id === own)).toSorted((a, b) => Math.abs(log10(a.width) - this.zoom) - Math.abs(log10(b.width) - this.zoom))[0]!
    if (near.id !== this.at && Math.abs(log10(near.width) - this.zoom) < 0.9) { this.at = near.id; this.on.stop(near) }
  }
  private touch(): void { this.fly = null; this.after = ''; this.on.touched() }
  private readonly wheel = (e: WheelEvent) => { e.preventDefault(); this.by(max(-0.4, min(0.4, e.deltaY * (e.deltaMode ? 0.05 : 0.0016)))) }
  private readonly down = (e: PointerEvent) => { this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }) }
  private readonly up = (e: PointerEvent) => { this.fingers.delete(e.pointerId) }
  private readonly move = (e: PointerEvent) => {
    const was = this.fingers.get(e.pointerId)
    if (!was) return
    const now = { x: e.clientX, y: e.clientY }
    const other = [...this.fingers].find(([id]) => id !== e.pointerId)?.[1]
    this.fingers.set(e.pointerId, now)
    if (other) { const [a, b] = [was, now].map((p) => hypot(p.x - other.x, p.y - other.y)); if (a! > 10 && b! > 10) this.by(Math.log2(a! / b!) * 0.75); return }
    if (hypot(now.x - was.x, now.y - was.y) > 0) { this.touch(); this.yaw -= (now.x - was.x) * 0.006; this.pitch = max(-1.5, min(1.5, this.pitch + (now.y - was.y) * 0.006)) }
  }

  // --- Drawing ---

  private readonly made = new Map<Cloud, { buffer: WebGLBuffer; count: number } | null>()
  private cloud(cloud: Cloud): { buffer: WebGLBuffer; count: number } | null {
    const has = this.made.get(cloud)
    if (has !== undefined) return has
    this.made.set(cloud, null)
    const values: number[] = []
    const store = () => {
      const { gl } = this
      if (!gl || this.removed) return
      const buffer = gl.createBuffer()!
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW)
      this.made.set(cloud, { buffer, count: values.length / 8 })
    }
    const done = cloud.build((p, c, size, alpha = 1) => values.push(...p, ...c, alpha, size))
    if (done) void done.then(store).catch((error) => console.warn('cosmos:', error))
    else store()
    return this.made.get(cloud) ?? null
  }
  private readonly draw = (now: number) => {
    if (this.removed) return
    this.frame = requestAnimationFrame(this.draw)
    const dt = min(0.1, (now - this.before) / 1000)
    this.before = now
    if (document.hidden) return
    this.step(now, dt)
    const { gl, programs, zoom, w, h, dpr, c } = this
    if (!gl || !programs) return
    const W = 10 ** zoom, micro = zoom < 0.9
    const show = (from: number, to: number) => (from < 0.9) !== micro ? 0 : smooth(from, from + 0.4, zoom) * (1 - smooth(to - 0.4, to, zoom))

    // The view turns from the plane of the planets to that of the galaxy.
    const wide = smooth(17.6, 20.4, zoom)
    const n = micro ? [0, 0, 1] as V : unit(add(mul([0, 0, 1], 1 - wide), GALACTIC_NORTH, wide))
    const u = unit(add([1, 0, 0], n, -n[0])), v = cross(n, u)
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const yaw = this.yaw + (still ? 0 : micro ? sin(this.t * 0.45) * 0.4 : this.fly ? 0 : this.t * 0.025)
    const z = add(mul(add(mul(u, cos(yaw)), v, sin(yaw)), cos(this.pitch)), n, sin(this.pitch))
    const x = add(mul(u, -sin(yaw)), v, cos(yaw)), y = cross(z, x)
    // Column by column.
    const m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]
    const middle = micro ? mul([-EYE[0], 0, -EYE[2] + 0.02], smooth(-1.6, 0, zoom)) : this.middle(zoom)
    const px = min(w, h), aspect = [2 * px / w, 2 * px / h]
    const see = (p: V): V => { const q = mul(add(p, middle, -1), 1 / W); return [dot3(x, q), dot3(y, q), dot3(z, q)] }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.clearColor(0, 0, 0, 0)
    gl.depthMask(true)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

    // Balls, from the farthest to the nearest.
    const visible = BALLS.flatMap((b) => { const a = show(b.from, b.to); if (a <= 0) return []; const at = see(b.at); const r = max(b.r / W, b.min / px); return at[2] > 1.6 || r > 40 || Math.abs(at[0]) > 4 || Math.abs(at[1]) > 6 ? [] : [{ b, a, at, r }] }).toSorted((p, q) => p.at[2] - q.at[2])
    if (visible.length) {
      const lamp = see([0, 0, 0])
      const values = new Float32Array(visible.length * 6 * 14)
      let i = 0
      for (const { b, a, at, r } of visible) {
        const light = micro ? [-0.5, 0.6, 0.75] : b.kind === 1 ? [0, 0, 1] : add(lamp, at, -1)
        for (const [qx, qy] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) values.set([...at, qx!, qy!, r, ...b.c, a, ...unit(light as V), b.kind], i++ * 14)
      }
      gl.useProgram(programs.ball)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.balls)
      gl.bufferData(gl.ARRAY_BUFFER, values, gl.DYNAMIC_DRAW)
      this.attributes(programs.ball, [['p', 3], ['q', 2], ['r', 1], ['c', 4], ['l', 4]], 14)
      gl.uniform2f(gl.getUniformLocation(programs.ball, 'w'), aspect[0]!, aspect[1]!)
      gl.drawArrays(gl.TRIANGLES, 0, visible.length * 6)
    }

    // Points of light, which add up where they are dense.
    gl.depthMask(false)
    gl.useProgram(programs.dots)
    const uniform = (name: string) => gl.getUniformLocation(programs.dots, name)
    gl.uniformMatrix3fv(uniform('m'), false, m)
    gl.uniform2f(uniform('w'), aspect[0]!, aspect[1]!)
    for (const cloud of CLOUDS) {
      const a = show(cloud.from, cloud.to)
      if (a <= 0) continue
      const it = this.cloud(cloud)
      if (!it) continue
      const k = cloud.far ? 2.6 : cloud.size / W
      const o = cloud.far ? [0, 0, 0] : mul(add(cloud.at(), middle, -1), 1 / W)
      gl.blendFunc(gl.ONE, cloud.solid ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE)
      if (cloud.far) gl.disable(gl.DEPTH_TEST); else gl.enable(gl.DEPTH_TEST)
      gl.bindBuffer(gl.ARRAY_BUFFER, it.buffer)
      this.attributes(programs.dots, [['p', 3], ['c', 4], ['s', 1]], 8)
      gl.uniform3f(uniform('o'), o[0]!, o[1]!, o[2]!)
      gl.uniform4f(uniform('v'), k, dpr * (cloud.far ? 3 : max(1, min(5, 1.7 * k ** 0.55))), a * (k < 0.12 ? 0.35 + k * 5 : 1), cloud.solid ? 1 : 0)
      gl.drawArrays(gl.POINTS, 0, it.count)
    }

    // Orbits and names.
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, w, h)
    const flat = (p: V): [number, number] | null => { const q = see(p); if (q[2] > 1.5) return null; const f = 1.8 / (1.8 - q[2]); return [w / 2 + q[0] * f * px, h / 2 - q[1] * f * px] }
    if (!micro && zoom < 14.4 && zoom > 9) {
      const css = getComputedStyle(this.root)
      c.strokeStyle = css.getPropertyValue('--a').trim() || '#4fe3ff'
      c.lineWidth = 1
      for (const { a, line } of ORBITS) {
        const alpha = smooth(0.02, 0.1, a / W) * (1 - smooth(8, 30, a / W)) * (1 - smooth(14, 14.4, zoom)) * 0.34
        if (alpha <= 0.01) continue
        c.globalAlpha = alpha
        c.beginPath()
        let pen = false
        for (const p of line) { const q = flat(p); if (q && Math.abs(q[0]) < 1e4 && Math.abs(q[1]) < 1e4) { c[pen ? 'lineTo' : 'moveTo'](...q); pen = true } else pen = false }
        c.stroke()
      }
    }
    c.font = "500 13px 'Red Hat Display', sans-serif"
    c.textBaseline = 'middle'
    const taken: number[][] = []
    for (const label of LABELS) {
      const alpha = show(label.from, label.to)
      const q = alpha > 0.03 && flat(label.at)
      if (!q || q[0] < 0 || q[0] > w || q[1] < 0 || q[1] > h) continue
      const wide = c.measureText(label.text).width, ball = visible.find((o) => o.b.at === label.at), off = min(px * 0.42, (ball ? ball.r * px * 0.72 : 3)) + 7
      const left = q[0] + off + wide > w - 6, tx = left ? q[0] - off - wide : q[0] + off, ty = q[1] - off * 0.7
      const box = [tx, ty - 9, tx + wide, ty + 9]
      if (taken.some((b) => b[0]! < box[2]! && b[2]! > box[0]! && b[1]! < box[3]! && b[3]! > box[1]!)) continue
      taken.push(box)
      c.globalAlpha = alpha * 0.95
      c.shadowColor = '#000'; c.shadowBlur = 5
      c.fillStyle = '#eef7fb'
      c.fillText(label.text, tx, ty)
      c.shadowBlur = 0
    }
    c.globalAlpha = 1
  }
  /** From far away the Sun or the middle of the galaxy, from near what the user wants to see. */
  private middle(zoom: number): V {
    const far = hypot(...this.focus)
    const home = far ? mul(this.focus, 1 - smooth(log10(far) + 0.05, log10(far) + 0.95, zoom)) : this.focus
    return zoom > 20 ? add(mul(home, 1 - smooth(20.3, 21, zoom)), CORE, smooth(20.3, 21, zoom)) : home
  }
  private attributes(program: WebGLProgram, list: [string, number][], stride: number): void {
    const gl = this.gl!
    for (let i = 0; i < 5; i++) gl.disableVertexAttribArray(i)
    let at = 0
    for (const [name, size] of list) { const where = gl.getAttribLocation(program, name); gl.enableVertexAttribArray(where); gl.vertexAttribPointer(where, size, gl.FLOAT, false, stride * 4, at * 4); at += size }
  }
}
const tilt = (id: string) => ({ galaxy: 0.95, solar: 0.62, blackhole: 0.17, saturn: 0.3, person: 0.02, eye: 0, dna: 0.08, water: 0, proton: 0.05, universe: 0.2 } as Record<string, number>)[id] ?? 0.35
/** Planets are seen from the sunny side, small things from the front. */
function side(id: string): number {
  if (SCALES.find((s) => s.id === id)!.width < 8) return 0
  const at = FOCUS[id]
  return at && hypot(...at) && id !== 'blackhole' ? Math.atan2(-at[1], -at[0]) + 0.7 : 0.6
}
