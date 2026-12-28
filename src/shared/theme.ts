/** Themes the user makes. Whatever colours are asked for, the result stays dark and readable. */
export const THEMES = { arc: 'Arc Blue', gold: 'Mark Gold', emerald: 'Emerald', violet: 'Violet', aurora: 'Aurora', sunset: 'Sunset', crimson: 'Crimson', sakura: 'Sakura', nebula: 'Nebula', frost: 'Frost' } as const
export interface OwnTheme { id: string; name: string; /** Main, second, highlight and background colour, as #rrggbb. */ a: string; b: string; h: string; bg: string }
export const MAX_THEMES = 12
export const HEX = /^#[0-9a-f]{6}$/i
export const OWN_ID = /^my-[a-z0-9]{4,12}$/

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb
const hex = (c: Rgb) => `#${c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')}`
const light = (c: Rgb) => { const [r, g, b] = c.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) as Rgb; return 0.2126 * r + 0.7152 * g + 0.0722 * b }
/** How well one colour can be read on another: 1 is not at all, 21 is black on white. */
export const contrast = (a: string, b: string): number => { const [x, y] = [light(rgb(a)), light(rgb(b))]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const mix = (a: Rgb, b: Rgb, part: number) => a.map((v, i) => v * (1 - part) + b[i]! * part) as Rgb
/** Lightens a colour until it can be read on the background. */
function readable(colour: string, bg: string, least: number): string {
  for (let part = 0; part <= 1; part += 0.04) { const c = hex(mix(rgb(colour), [1, 1, 1], part)); if (contrast(c, bg) >= least) return c }
  return '#ffffff'
}

/** Keeps the colours that were asked for as far as they can be read. */
export function fitTheme(t: Pick<OwnTheme, 'a' | 'b' | 'h' | 'bg'>): Pick<OwnTheme, 'a' | 'b' | 'h' | 'bg'> {
  let back = rgb(t.bg)
  // The core is made of light, so it needs the dark around it.
  while (light(back) > 0.006) back = mix(back, [0, 0, 0], 0.12)
  const bg = hex(back)
  return { bg, a: readable(t.a, bg, 8), b: readable(t.b, bg, 2.6), h: readable(t.h, bg, 8) }
}
/** Everything the style sheet needs. The quiet text is worked out from the main colour. */
export function themeColours(t: OwnTheme): Record<string, string> {
  const { a, b, h, bg } = fitTheme(t)
  const grey = mix(rgb(a), [0.62, 0.66, 0.7], 0.6)
  return { '--a': a, '--b': b, '--h': h, '--bg': bg, '--dim': readable(hex(grey), bg, 7), '--ink': '#eef4f8' }
}

function hsl(h: number, s: number, l: number): string {
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
  return hex([f(0), f(8), f(4)])
}
/** Colours that go together, for people who like surprises. */
export function surprise(random: () => number = Math.random): Pick<OwnTheme, 'a' | 'b' | 'h' | 'bg'> {
  const h = Math.floor(random() * 360)
  const step = [35, 60, 120, -40, -70][Math.floor(random() * 5)]!
  const at = (d: number) => ((h + d) % 360 + 360) % 360
  return fitTheme({ a: hsl(h, 0.95, 0.68), b: hsl(at(step), 0.85, 0.5), h: hsl(at(180 + step / 2), 0.95, 0.72), bg: hsl(at(step / 2), 0.55, 0.03) })
}
/** Finds a theme by its spoken name, built in or the user's own. Their own come first. */
export function findTheme(said: string, own: readonly OwnTheme[]): { id: string; name: string } | null {
  const clean = (s: string) => s.toLowerCase().replace(/\b(?:the|my|a|an|theme|colou?rs?)\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const q = clean(said)
  if (!q) return null
  const all = [...own.map(({ id, name }) => ({ id, name })), ...Object.entries(THEMES).map(([id, name]) => ({ id, name: name as string }))]
  return all.find((t) => clean(t.name) === q || t.id === q) ?? all.find((t) => q.length > 2 && ` ${clean(t.name)} `.includes(` ${q} `)) ?? null
}
