/** `log` counts how often it was done on each day, such as "2026-12-27". */
export interface Habit { id: string; text: string; createdAt: number; log: Record<string, number> }

const two = (n: number) => String(n).padStart(2, '0')
/** The user's own calendar day, `back` days ago. */
export function dayKey(now: number, back = 0): string {
  const d = new Date(now)
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() - back)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}
const KEEP = 400
export const LOG_KEY = /^\d{4}-\d\d-\d\d$/

/** One more, or one less, on that day. */
export function logged(h: Habit, by: number, now: number, back = 0): Habit {
  const oldest = dayKey(now, KEEP)
  const day = dayKey(now, back)
  const log = Object.fromEntries(Object.entries({ ...h.log, [day]: Math.min(99, Math.max(0, (h.log[day] ?? 0) + by)) }).filter(([d, n]) => n > 0 && d > oldest))
  return { ...h, log }
}
export const doneOn = (h: Habit, now: number, back = 0): number => h.log[dayKey(now, back)] ?? 0
/** Days in a row up to today. A day that is not over yet does not break it. */
export function streak(h: Habit, now: number): number {
  let back = doneOn(h, now) ? 0 : 1
  let days = 0
  while (doneOn(h, now, back)) { days++; back++ }
  return days
}
/** The last days, oldest first, for the chart. */
export const recent = (h: Habit, now: number, days = 14): { day: string; count: number }[] =>
  Array.from({ length: days }, (_, i) => ({ day: dayKey(now, days - 1 - i), count: doneOn(h, now, days - 1 - i) }))

/** The same habit from two devices: earlier days keep the higher count, today follows the newer change. */
export function mergeHabit(old: Habit | undefined, next: Habit, now: number): Habit {
  if (!old) return next
  const today = dayKey(now)
  const log = { ...next.log }
  for (const [day, n] of Object.entries(old.log)) if (day < today) log[day] = Math.max(n, log[day] ?? 0)
  return { ...next, log }
}

const IRREGULAR: Record<string, string> = { drank: 'drink', drunk: 'drink', ran: 'run', ate: 'eat', eaten: 'eat', slept: 'sleep', swam: 'swim', wrote: 'write', written: 'write', took: 'take', taken: 'take', rode: 'ride', woke: 'wake', got: 'get', made: 'make', meditation: 'meditate', workout: 'train', gym: 'train' }
const FILLER = new Set('i ive have had just my the a an some of to today yesterday for did do done been went go going gone in on it and again finished finish with at up me now already glass glasses minutes minute'.split(' '))
function stem(word: string): string {
  let w = IRREGULAR[word] ?? word
  if (/ie[ds]$/.test(w) && w.length > 4) w = `${w.slice(0, -3)}y`
  else if (/(?:ing|ed)$/.test(w) && w.length > 5) w = w.replace(/(?:ing|ed)$/, '')
  else if (/[^s]s$/.test(w) && w.length > 3) w = w.slice(0, -1)
  w = w.replace(/e$/, '').replace(/([^aeiou])\1$/, '$1')
  return IRREGULAR[w] ? stem(IRREGULAR[w]!) : w
}
const stems = (text: string) => [...new Set((text.toLowerCase().replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !FILLER.has(w)).map(stem))]

/** Reads "I drank water" or "Yesterday I trained" when it is about one of these habits. */
export function saidHabit(said: string, habits: Habit[]): { habit: Habit; back: number } | null {
  const text = said.replace(/[’‘]/g, "'").trim().replace(/^(?:(?:hey|ok|okay) )?jarvis[,.!:]? +/i, '')
  const lead = /^(?:(?:yesterday|today),? )?(?:i(?:'ve| have)?|log|track|count|done with|finished) /i.exec(text)
  if (!lead || /\?|n't\b|\b(?:not|never|no|will|want|should|could|would|need|must|going to|if|when|how|like|love|hate|always|usually|often|until|before)\b/i.test(text)) return null
  const words = stems(text.slice(lead[0].length))
  if (!words.length || words.length > 6) return null
  const fits = habits.map((habit) => ({ habit, need: stems(habit.text) })).filter(({ need }) => need.length && need.every((w) => words.includes(w)) && words.length - need.length <= 3)
  const best = fits.toSorted((a, b) => b.need.length - a.need.length)
  // Two that fit equally well are left for the AI, which can ask.
  if (!best.length || (best[1] && best[1].need.length === best[0]!.need.length)) return null
  return { habit: best[0]!.habit, back: /\byesterday\b/i.test(text) ? 1 : 0 }
}

/** What he says after one was logged. */
export function habitLine(h: Habit, now: number, back = 0): string {
  const n = streak(h, now)
  const times = doneOn(h, now, back)
  return `Noted: ${h.text}${back ? ', yesterday' : times > 1 ? `, ${times} times today` : ''}. ${n > 1 ? `That is ${n} days in a row.` : 'A good start.'}`
}
/** A spoken overview of all habits. */
export function habitsLine(habits: Habit[], now: number): string {
  if (!habits.length) return 'You are not tracking any habits yet. Say, for example, "Track a habit called drink water".'
  return habits.map((h) => { const n = streak(h, now); return `${h.text}: ${doneOn(h, now) ? 'done today' : 'not yet today'}${n ? `, ${n} ${n === 1 ? 'day' : 'days'} in a row` : ''}.` }).join(' ')
}
