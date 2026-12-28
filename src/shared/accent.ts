/** Helps JARVIS to understand people who speak with an accent. */

interface Accent { name: string; /** What speech recognition typically gets wrong. */ mixes: string }
export const ACCENTS = {
  none: { name: 'No accent set', mixes: '' },
  uk: { name: 'Ukrainian', mixes: '"th" as s, z, t, d or f (think/sink, this/zis), w and v, long and short vowels (ship/sheep, full/fool), a and e (bad/bed), h and g, hard endings (bag/back, need/neat), "ng" as n or nk, and missing "a" and "the"' },
  ru: { name: 'Russian', mixes: '"th" as s, z, t, d or f (think/sink, this/zis), w and v, long and short vowels (ship/sheep, full/fool), a and e (bad/bed), h as a rough kh, hard endings (bag/back, need/neat), "ng" as n or nk, and missing "a" and "the"' },
  pl: { name: 'Polish', mixes: '"th" as t, d, f or v, w and v, long and short vowels (ship/sheep), a and e (bad/bed), hard endings (bag/back), "ng" as nk, and missing "a" and "the"' },
  cs: { name: 'Czech or Slovak', mixes: '"th" as s, z, t or d, w and v, a and e (bad/bed), hard endings (bag/back), and missing "a" and "the"' },
  bg: { name: 'Bulgarian or Serbian', mixes: '"th" as t, d, s or z, w and v, long and short vowels (ship/sheep), a and e (bad/bed), and hard endings (bag/back)' },
  ro: { name: 'Romanian', mixes: '"th" as t, d, s or z, w and v, long and short vowels (ship/sheep), and a and e (bad/bed)' },
  hu: { name: 'Hungarian', mixes: '"th" as s, z, t or d, w and v, a and e (bad/bed), and stress on the first syllable' },
  de: { name: 'German', mixes: '"th" as s or z, w and v, a and e (bad/bed), j as ch, and hard endings (bag/back, need/neat)' },
  nl: { name: 'Dutch', mixes: '"th" as t, d or s, a and e (bad/bed), v and f, and hard endings (bag/back)' },
  nordic: { name: 'Nordic', mixes: '"th" as t or d, z as s, w and v, and j as y' },
  fr: { name: 'French', mixes: '"th" as s or z, a silent h (hear/ear), long and short vowels (ship/sheep), ch as sh, and stress on the last syllable' },
  es: { name: 'Spanish', mixes: 'b and v, long and short vowels (ship/sheep), an e before s (school/eschool), j and y, z as s, sh and ch, and lost endings' },
  pt: { name: 'Portuguese', mixes: '"th" as t, d, s or f, long and short vowels (ship/sheep), t as ch, a silent h, r as h, and an extra vowel at the end' },
  it: { name: 'Italian', mixes: '"th" as t or d, long and short vowels (ship/sheep), a silent h, and an extra vowel at the end' },
  el: { name: 'Greek', mixes: 'sh as s, ch as ts, j as dz, long and short vowels (ship/sheep), and a rough h' },
  tr: { name: 'Turkish', mixes: '"th" as t, d or s, w and v, hard endings (bag/back), and an extra vowel between consonants' },
  ar: { name: 'Arabic', mixes: 'p and b (park/bark), v and f, e and i, "th" as s, z, t or d, and an extra vowel between consonants' },
  he: { name: 'Hebrew', mixes: '"th" as t, d, s or z, w and v, long and short vowels (ship/sheep), and a throaty r' },
  hi: { name: 'Indian', mixes: 'v and w, "th" as t or d, t and d with a rolled tongue, p, t and k without breath, and z as j' },
  zh: { name: 'Chinese', mixes: 'l, r and n, "th" as s, z or d, v as w or f, long and short vowels (ship/sheep), and lost endings' },
  ja: { name: 'Japanese', mixes: 'l and r, "th" as s or z, v as b, f as h, and an extra vowel after consonants' },
  ko: { name: 'Korean', mixes: 'l and r, f as p, v as b, z as j, "th" as s, t or d, and an extra vowel at the end' },
  vi: { name: 'Vietnamese', mixes: 'lost endings, "th" as t or d, sh as s, p as b, and l and n' },
  id: { name: 'Indonesian', mixes: '"th" as t or d, f and v as p, z as s or j, and hard endings' },
  other: { name: 'Another accent', mixes: 'sounds that are close to each other, long and short vowels, and lost endings' }
} as const satisfies Record<string, Accent>
export type AccentName = keyof typeof ACCENTS
export const ACCENT_NAMES = Object.keys(ACCENTS) as [AccentName, ...AccentName[]]

/** What speech recognition writes, and what the user really says. */
export interface Correction { heard: string; meant: string }
export const MAX_CORRECTIONS = 60

/** How long a pause may last before he takes the sentence as finished, in milliseconds. */
export const PAUSES = { short: 600, longer: 1100, longest: 1900 } as const
export type PauseName = keyof typeof PAUSES
export const PAUSE_NAMES = Object.keys(PAUSES) as [PauseName, ...PauseName[]]
export const PAUSE_TEXT: Record<PauseName, string> = { short: 'Normal', longer: 'Give me more time', longest: 'Give me a lot of time' }

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const plain = (s: string) => (s.toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}']+/gu) ?? []).join(' ')
/** Puts right what is known to be misheard. Only whole words count, and the longest phrase goes first. */
export function fixHeard(text: string, corrections: readonly Correction[]): string {
  const known = new Map(corrections.map((c) => [plain(c.heard), c.meant]))
  known.delete('')
  if (!known.size) return text
  const phrases = [...known.keys()].toSorted((a, b) => b.length - a.length).map((p) => p.split(' ').map((w) => escape(w).replaceAll("'", "['’‘]")).join("[^\\p{L}\\p{N}'’‘]+"))
  // One pass, so that a correction never changes the result of another.
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}'’‘])(?:${phrases.join('|')})(?![\\p{L}\\p{N}'’‘])`, 'giu'), (found, at: number) => {
    const meant = known.get(plain(found)) ?? found
    return at === 0 ? meant.charAt(0).toUpperCase() + meant.slice(1) : meant
  })
}

/** Adds a correction, or replaces the one for the same words. Null when it makes no sense. */
export function withCorrection(all: readonly Correction[], heard: string, meant: string): Correction[] | null {
  const [h, m] = [heard, meant].map((s) => s.replace(/\s+/g, ' ').trim().replace(/[.!?,]+$/, ''))
  if (!h || !m || h.length > 80 || m.length > 80 || plain(h).length < 2 || plain(h) === plain(m)) return null
  return [...all.filter((c) => plain(c.heard) !== plain(h)), { heard: h, meant: m }].slice(-MAX_CORRECTIONS)
}

/** Told to the AI, so that it reads what was heard with the accent in mind. */
export function accentPrompt(accent: AccentName): string[] {
  if (accent === 'none') return []
  const { name, mixes } = ACCENTS[accent]
  const who = accent === 'other' ? 'a strong accent' : `${/^[AEI]/.test(name) ? 'an' : 'a'} ${name} accent`
  return ['## How the user speaks', `The user speaks English with ${who}, and what they say is turned into text by a program that often mishears it. Typical mix-ups: ${mixes}. If a message makes little sense, say it aloud in your mind with that accent, find the words that sound alike and fit the situation, and act on those. Names of programs, songs and people are misheard most. Do not mention the accent, the mishearing or their grammar. If two meanings are equally likely, ask one short question that names both. Before anything that cannot be undone, say what you understood.`]
}

/** Sentences for trying out how well he understands. They hold the sounds that accents change most. */
export const PRACTICE = [
  'Set the volume to thirty three percent',
  'Remind me to wash the white van on Thursday',
  'What is the weather like in the south this evening',
  'Open the third folder and read the last sheet',
  'Add bread, cheese and three red apples to my list'
] as const

const DIGITS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', thirty: '30' }
/** Services write numbers in their own way, which is no mistake. */
const compared = (s: string) => plain(s.replace(/\bthirty[ -]three\b/gi, '33').replace(/(\d) ?%/g, '$1 percent')).split(' ').filter(Boolean).map((w) => DIGITS[w] ?? w)

/** Compares what was said with what was heard: how many words were right, and which were not. */
export function compare(said: string, heard: string): { right: number; of: number; wrong: Correction[] } {
  const a = compared(said), b = compared(heard)
  // The usual table of the fewest changes from one to the other.
  const cost = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)))
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) cost[i]![j] = Math.min(cost[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), cost[i - 1]![j]! + 1, cost[i]![j - 1]! + 1)
  let i = a.length, j = b.length, right = 0
  const wrong: Correction[] = []
  let meant: string[] = [], got: string[] = []
  const close = () => { if (meant.length && got.length) wrong.unshift({ heard: got.join(' '), meant: meant.join(' ') }); meant = []; got = [] }
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && cost[i]![j] === cost[i - 1]![j - 1]) { close(); right++; i--; j-- }
    else if (i > 0 && j > 0 && cost[i]![j] === cost[i - 1]![j - 1]! + 1) { meant.unshift(a[--i]!); got.unshift(b[--j]!) }
    else if (i > 0 && cost[i]![j] === cost[i - 1]![j]! + 1) meant.unshift(a[--i]!)
    else got.unshift(b[--j]!)
  }
  close()
  return { right, of: a.length, wrong }
}
