// How English text is written out before it becomes sounds. Follows kokoro-js 1.2.1 (Apache-2.0).
const two = (n: number) => (n < 10 ? `oh ${n}` : String(n))

function clockOrYear(found: string): string {
  if (found.includes('.')) return found
  if (found.includes(':')) {
    const [hours, minutes] = found.split(':').map(Number) as [number, number]
    return minutes === 0 ? `${hours} o'clock` : `${hours} ${two(minutes)}`
  }
  const year = Number.parseInt(found.slice(0, 4), 10)
  if (year < 1100 || year % 1000 < 10) return found
  const s = found.endsWith('s') ? 's' : ''
  const rest = year % 100
  if (rest === 0 && year % 1000 >= 100) return `${found.slice(0, 2)} hundred${s}`
  return `${found.slice(0, 2)} ${two(rest)}${s}`
}

function money(found: string): string {
  const [unit, small] = found[0] === '$' ? ['dollar', ['cent', 'cents']] : found[0] === '€' ? ['euro', ['cent', 'cents']] : ['pound', ['penny', 'pence']]
  const [whole, part] = found.slice(1).replaceAll(',', '').split('.') as [string, string?]
  const main = `${whole} ${unit}${whole === '1' ? '' : 's'}`
  if (!part) return main
  const n = Number(part.padEnd(2, '0'))
  return `${main} and ${n} ${n === 1 ? small![0] : small![1]}`
}

export function written(text: string): string {
  return text
    .replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/[()]/g, ', ')
    .replace(/[^\S \n]/g, ' ')
    .replace(/\bJARVIS\b/g, 'Jarvis')
    .replace(/\bDr\.(?= [A-Z])/g, 'Doctor').replace(/\bMr\./g, 'Mister').replace(/\bMs\./g, 'Miss').replace(/\bMrs\./g, 'Mrs').replace(/\betc\./gi, 'etcetera')
    .replace(/(-?\d+(?:\.\d+)?) ?°(?: ?([CF])\b)?/g, (_m, n: string, unit?: string) => `${n} degrees${unit === 'F' ? ' Fahrenheit' : ''}`)
    .replace(/(\d) ?%/g, '$1 percent').replace(/ & /g, ' and ')
    .replace(/(?<![:\d])(?:[01]?\d|2[0-3]):[0-5]\d(?![:\d])|(?<![\d.])\d{4}s?\b(?!\.\d)/g, clockOrYear)
    .replace(/[$£€]\d+(?:,\d{3})*(?:\.\d{1,2})?\b/g, money)
    .replace(/(?<=\d),(?=\d{3}\b)/g, '')
    .replace(/(?<![\w])-(?=\d)/g, 'minus ')
    .replace(/(\d*)\.(\d+)/g, (_m, a: string, b: string) => `${a || '0'} point ${b.split('').join(' ')}`)
    .replace(/(?<=\d)[-–](?=\d)/g, ' to ')
    .replace(/(?:[A-Za-z]\.){2,}/g, (found) => found.replaceAll('.', ' ').trim())
    .replace(/ {2,}/g, ' ').trim()
}

const PUNCTUATION = /(\s*[;:,.!?—…"]+\s*)+/g

/** `sounds` turns a piece of text without punctuation into the letters of the phonetic alphabet. */
export async function pronounce(text: string, sounds: (piece: string) => Promise<string[]>): Promise<string> {
  const plain = written(text)
  let out = ''
  let from = 0
  const piece = async (to: number) => { const part = plain.slice(from, to); if (part.trim()) out += (await sounds(part)).join(' ') }
  for (const m of plain.matchAll(PUNCTUATION)) { await piece(m.index); out += m[0]; from = m.index + m[0].length }
  await piece(plain.length)
  return out.replace(/ʲ/g, 'j').replace(/r/g, 'ɹ').replace(/x/g, 'k').replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ').replace(/ z(?=[;:,.!?—…" ]|$)/g, 'z').replace(/\s+/g, ' ').trim()
}

/** The model takes at most 510 sounds at once. Longer text is cut after punctuation or a word. */
export function portions(sounds: string, max = 400): string[] {
  const out: string[] = []
  let rest = sounds
  while (rest.length > max) {
    const part = rest.slice(0, max)
    const at = Math.max(...[...part.matchAll(/[;:,.!?—…] /g)].map((m) => m.index + 1), 0)
    const cut = at > max / 3 ? at : Math.max(part.lastIndexOf(' '), 0) || max
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  return rest ? [...out, rest] : out
}
