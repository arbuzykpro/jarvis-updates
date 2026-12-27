import type { ThemeName } from '../../shared/types'

/** The colours themselves are in style.css. Returns whether anything changed. */
export function applyTheme(name: ThemeName): boolean {
  const { dataset } = document.documentElement
  if (dataset.t === name) return false
  dataset.t = name
  return true
}
/** A colour of the current theme, such as "--a", as "r g b" for drawing. */
export function colour(name: string): string {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ')
}
