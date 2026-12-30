import { readFileSync } from 'node:fs'

/** Tools whose answers come from the real world, so what they return may stand on a page. */
export const SOURCES = ['web_search', 'read_page', 'news', 'look_up']
const ADDRESS = /https?:\/\/[^\s<>"'`()[\]{}\\|]+/g
/** These say how a page is made, and claim nothing about the world. */
const TECHNICAL = /^(?:localhost|127\.|\[|(?:.+\.)?(?:w3\.org|schema\.org|example\.(?:com|org|net)|googleapis\.com|gstatic\.com|jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com)$)/
const MONEY = /\d\s?(?:€|₴|£|zł|грн|uah|eur|usd|euro?s?\b|dollars?\b)|[€£₴]\s?\d|\$\s?\d+(?:[.,]\d\d)?\b|(?:ціна|price|preis|precio)[^<\n]{0,12}(?:грн|₴|€|\$|£|uah|eur|usd)/iu

/** The same page, however its address is written. */
function same(address: string): { host: string; path: string } | null {
  try {
    const u = new URL(address.replace(/&amp;/g, '&').replace(/[.,;:!?]+$/, ''))
    return { host: u.hostname.replace(/^www\./, '').toLowerCase(), path: decodeURI(u.pathname).replace(/\/+$/, '') }
  } catch { return null }
}
const keyOf = (address: string): string => { const a = same(address); return a ? a.host + a.path : '' }
/** Remembers every address in a text that came from a search or from the user. */
export function learn(known: Set<string>, text: string): void { for (const [url] of text.matchAll(ADDRESS)) { const key = keyOf(url); if (key) known.add(key) } }

/** What a finished page claims about real shops and prices without anybody having looked it up. */
export function invented(files: string[], known: ReadonlySet<string>): string[] {
  const links = new Set<string>()
  let prices = false, outside = false
  for (const file of files) {
    if (!/\.(?:html?|js|cjs|mjs|json|md|txt|csv)$/i.test(file)) continue
    let text = ''
    try { text = readFileSync(file, 'utf8') } catch { continue }
    let real = false
    for (const [url] of text.matchAll(ADDRESS)) {
      const a = same(url)
      if (!a || TECHNICAL.test(a.host)) continue
      real = true
      // The front page of a shop is common knowledge. A page inside it has to be found first.
      if (a.path && !known.has(a.host + a.path)) links.add(url)
    }
    if (real) { outside = true; prices ||= MONEY.test(text) }
  }
  const out: string[] = []
  const how = 'Look it up with web_search and read_page now. Keep only what you really find, with the address of its page. Remove every product, price, shop and link you cannot find, and write on the page what is missing.'
  if (links.size) out.push(`These addresses were never found by a search, so they are invented, and the facts beside them too: ${[...links].slice(0, 8).join(' ')}. ${how}`)
  else if (outside && prices && !known.size) out.push(`The page shows real shops and prices that nobody has looked up. ${how}`)
  return out
}
