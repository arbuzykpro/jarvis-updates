import a from './lang/a.txt?raw'
import b from './lang/b.txt?raw'
import c from './lang/c.txt?raw'
import d from './lang/d.txt?raw'
import f from './lang/f.txt?raw'

/** The languages of the buttons and of his fixed lines. Everything else he says comes from the AI, in any language. */
export const UI_LANGUAGES = ['en', 'uk', 'de', 'es'] as const
export type UiLanguage = (typeof UI_LANGUAGES)[number]
export const UI_NAMES: Record<UiLanguage, string> = { en: 'English', uk: 'Українська', de: 'Deutsch', es: 'Español' }
export const LOCALES: Record<UiLanguage, string> = { en: 'en-GB', uk: 'uk-UA', de: 'de-DE', es: 'es-ES' }

interface Pattern { test: RegExp; to: string; holes: number; weight: number }
interface Book { exact: Map<string, string>; patterns: Pattern[]; known: Map<string, string | null> }

/** One text per line: English, Ukrainian, German, Spanish. {} is a changing part, [one/few/many] follows the first number. */
export const rows = (source = [a, b, c, d, f].join('\n')): string[][] => source.split(/\r?\n/).filter((l) => l.includes('|')).map((l) => l.split('|'))

const books = new Map<UiLanguage, Book>()
function book(lang: UiLanguage): Book {
  let b = books.get(lang)
  if (b) return b
  const at = UI_LANGUAGES.indexOf(lang)
  b = { exact: new Map(), patterns: [], known: new Map() }
  for (const row of rows()) {
    const from = row[0]!, to = row[at]!
    if (!from.includes('{}')) { if (!b.exact.has(from)) b.exact.set(from, to); continue }
    const parts = from.split('{}').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    b.patterns.push({ test: new RegExp(`^${parts.join('([^]+?)')}$`), to, holes: parts.length - 1, weight: from.replaceAll('{}', '').length })
  }
  // The most exact pattern first.
  b.patterns.sort((x, y) => y.weight - x.weight || x.holes - y.holes)
  books.set(lang, b)
  return b
}

const few = (n: number, lang: UiLanguage): number => {
  if (lang !== 'uk') return n === 1 ? 0 : 1
  const ten = n % 10, hundred = n % 100
  return !Number.isInteger(n) ? 1 : ten === 1 && hundred !== 11 ? 0 : ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? 1 : 2
}

const DATE = /^(?:on )?(?:(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)?,? ?(?:(\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December)(?: (\d{4}))?)?$/
const DAYS = ['Sun', 'Mon', 'Tues', 'Wednes', 'Thurs', 'Fri', 'Satur']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
function date(text: string, lang: UiLanguage): string | null {
  const m = DATE.exec(text)
  if (!m || (!m[1] && !m[2])) return null
  // 7 January 2024 was a Sunday.
  if (!m[2]) return new Date(2024, 0, 7 + DAYS.indexOf(m[1]!)).toLocaleDateString(LOCALES[lang], { weekday: 'long' })
  const weekday = m[1] ? `${new Date(2024, 0, 7 + DAYS.indexOf(m[1])).toLocaleDateString(LOCALES[lang], { weekday: 'long' })}, ` : ''
  return weekday + new Date(Number(m[4] ?? 2024), MONTHS.indexOf(m[3]!), Number(m[2])).toLocaleDateString(LOCALES[lang], { day: 'numeric', month: 'long', ...(m[4] ? { year: 'numeric' } : {}) })
}

/** One phrase or sentence, or null when it is not in the book. */
function phrase(text: string, lang: UiLanguage, depth = 0): string | null {
  const b = book(lang)
  const exact = b.exact.get(text)
  if (exact !== undefined) return exact
  const had = b.known.get(text)
  if (had !== undefined) return had
  // "2 hours and 5 minutes" before "{} minutes", which would swallow all of it.
  let found = date(text, lang) ?? (depth && /^\d+ \S+ and \d+ \S+$/.test(text) ? both(text, lang, depth) : null)
  if (found === null && depth < 3 && text.length < 700) for (const p of b.patterns) {
    const m = p.test.exec(text)
    if (!m) continue
    const holes = m.slice(1).map((part) => list(part, lang, depth + 1) ?? phrase(part, lang, depth + 1) ?? both(part, lang, depth + 1) ?? part)
    const n = Number(m.slice(1).map((part) => /^\d+(?:\.\d+)?/.exec(part)?.[0]).find(Boolean) ?? 0)
    let i = 0
    found = p.to.replace(/\{(\d?)\}/g, (_, at: string) => holes[at ? Number(at) - 1 : i++] ?? '').replace(/\[([^\]/]+(?:\/[^\]/]+)+)\]/g, (_, forms: string) => { const f = forms.split('/'); return f[Math.min(few(n, lang), f.length - 1)]! })
    break
  }
  if (b.known.size > 4000) b.known.clear()
  b.known.set(text, found)
  return found
}
/** "Groq key, JARVIS voice download", when every item is known. Comes first, because "{} key" would swallow a whole list. */
function list(text: string, lang: UiLanguage, depth: number): string | null {
  if (!text.includes(', ') || book(lang).exact.has(text) || DATE.test(text)) return null
  const items = text.split(', ').map((item) => phrase(item, lang, depth))
  return items.every((item) => item !== null) ? items.join(', ') : null
}
const AND: Record<UiLanguage, string> = { en: 'and', uk: 'і', de: 'und', es: 'y' }
/** "2 hours and 5 minutes", when both halves are known. */
function both(text: string, lang: UiLanguage, depth: number): string | null {
  const [x, y, more] = text.split(' and ')
  if (!x || !y || more !== undefined) return null
  const l = phrase(x, lang, depth), r = phrase(y, lang, depth)
  return l !== null && r !== null ? `${l} ${AND[lang]} ${r}` : null
}

/** Puts one of JARVIS's own texts into the user's language. `whole` is false when a part stayed English. */
export function translate(text: string, lang: UiLanguage): { text: string; whole: boolean } {
  const core = text.trim()
  if (lang === 'en' || !/\p{L}/u.test(core)) return { text, whole: true }
  const at = text.indexOf(core)
  const wrap = (s: string) => text.slice(0, at) + s + text.slice(at + core.length)
  const one = phrase(core, lang)
  if (one !== null) return { text: wrap(one), whole: true }
  const parts = core.split(/(?<=[.!?…]) +(?=[\p{Lu}“"\d])/u)
  if (parts.length < 2) return { text, whole: false }
  let whole = true
  // Two sentences can belong to one text in the book, so the longest match wins.
  const out: string[] = []
  for (let i = 0; i < parts.length;) {
    let taken = 0
    for (let n = Math.min(4, parts.length - i); n > 0 && !taken; n--) {
      const hit = phrase(parts.slice(i, i + n).join(' '), lang)
      if (hit !== null) { out.push(hit); taken = n }
    }
    if (!taken) { out.push(parts[i]!); whole = false; taken = 1 }
    i += taken
  }
  return { text: wrap(out.join(' ')), whole }
}
export const tr = (text: string, lang: UiLanguage): string => translate(text, lang).text
