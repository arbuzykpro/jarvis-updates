import { themeColours, type OwnTheme } from '../../shared/theme'

const PARTS = ['--a', '--b', '--h', '--bg', '--dim', '--ink']
let shown = ''
/** Colours an element, or everything. Built-in themes are in style.css; those of the user are set here. */
export function paint(element: HTMLElement, name: string, own: OwnTheme | undefined): void {
  const colours = own ? themeColours(own) : {}
  for (const part of PARTS) if (colours[part]) element.style.setProperty(part, colours[part]); else element.style.removeProperty(part)
  element.dataset.t = own ? own.id : name
}
/** Returns whether anything changed. */
export function applyTheme(name: string, own: readonly OwnTheme[]): boolean {
  const mine = own.find((t) => t.id === name)
  const now = JSON.stringify([name, mine])
  if (now === shown) return false
  shown = now
  // Emptied first, so that whoever watches the name also hears of new colours under the same name.
  document.documentElement.dataset.t = ''
  paint(document.documentElement, name.startsWith('my-') ? 'arc' : name, mine)
  return true
}
/** A colour of the current theme, such as "--a", as "r g b" for drawing. */
export function colour(name: string): string {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ')
}
