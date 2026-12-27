import type { ThemeName } from '../../shared/types'

/** The hue that replaces the cyan of the original design. Null keeps the design exactly as it is. */
const HUES: Record<ThemeName, number | null> = { arc: null, gold: 38, emerald: 148, violet: 272 }
const CENTRE = 195
let hue: number | null = null

/** Changes only blue and cyan. Green, amber and red keep their meaning. */
function shift(r: number, g: number, b: number): [number, number, number] {
  if (hue === null) return [r, g, b]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (!d) return [r, g, b]
  const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4)
  if (h < 168 || h > 248) return [r, g, b]
  const to = (hue + (h - CENTRE) * 0.3 + 360) % 360
  const part = (n: number) => { const k = (n + to / 60) % 6; const v = max - d * Math.max(0, Math.min(k, 4 - k, 1)); return hue === HUES.violet ? v + (max - v) * 0.32 : v }
  return [part(5), part(3), part(1)].map(Math.round) as [number, number, number]
}

const cache = new Map<string, string>()
/** A colour as "r g b", in the current theme. */
export function tint(rgb: string): string {
  let found = cache.get(rgb)
  if (!found) { const [r, g, b] = rgb.split(' ').map(Number); found = shift(r!, g!, b!).join(' '); cache.set(rgb, found) }
  return found
}
export const tintHex = (hex: number): number => { const [r, g, b] = shift(hex >> 16, (hex >> 8) & 255, hex & 255); return (r << 16) | (g << 8) | b }

function recolour(css: string): string {
  return css.replace(/#([\da-f]{3,8})\b|rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)([^)]*)\)/gi, (all, hex: string | undefined, r: string, g: string, b: string, rest: string) => {
    if (hex) {
      const long = hex.length < 6 ? [...hex].map((c) => c + c).join('') : hex
      const [x, y, z] = shift(...([0, 2, 4].map((i) => parseInt(long.slice(i, i + 2), 16)) as [number, number, number]))
      return `#${[x, y, z].map((v) => v.toString(16).padStart(2, '0')).join('')}${long.slice(6)}`
    }
    const alpha = /[\d.]+%?/.exec(rest)?.[0]
    return `rgb(${shift(Number(r), Number(g), Number(b)).join(' ')}${alpha ? ` / ${alpha}` : ''})`
  })
}

const originals = new Map<CSSStyleRule, string>()
function visit(rules: CSSRuleList): void {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      if (!originals.has(rule)) originals.set(rule, rule.style.cssText)
      const text = originals.get(rule)!
      const next = hue === null ? text : recolour(text)
      if (rule.style.cssText !== next) rule.style.cssText = next
    }
    if ('cssRules' in rule && !(rule instanceof CSSKeyframesRule)) visit((rule as CSSGroupingRule).cssRules)
  }
}

export function applyTheme(name: ThemeName): boolean {
  if (HUES[name] === hue) return false
  hue = HUES[name]
  cache.clear()
  for (const sheet of document.styleSheets) visit(sheet.cssRules)
  return true
}
