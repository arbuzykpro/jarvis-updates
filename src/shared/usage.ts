/** How long each program was used, by day. Only names of programs and seconds, never what was in them. */
export type UsageLog = Record<string, Record<string, number>>
/** `app` is "*" for all programs together. */
export interface Limit { app: string; minutes: number }
export const MAX_LIMITS = 20
export const KEEP_DAYS = 30

export const dayKey = (ms: number, back = 0): string => { const d = new Date(ms); d.setDate(d.getDate() - back); return d.toLocaleDateString('sv-SE') }

export function addUsage(log: UsageLog, app: string, seconds: number, now: number): UsageLog {
  const day = dayKey(now)
  const oldest = dayKey(now, KEEP_DAYS - 1)
  const kept = Object.fromEntries(Object.entries(log).filter(([d]) => d >= oldest))
  return { ...kept, [day]: { ...kept[day], [app]: Math.round(((kept[day]?.[app] ?? 0) + seconds) * 10) / 10 } }
}
export const total = (day: Record<string, number> | undefined): number => Object.values(day ?? {}).reduce((n, s) => n + s, 0)
export const ranked = (day: Record<string, number> | undefined): { app: string; seconds: number }[] => Object.entries(day ?? {}).map(([app, seconds]) => ({ app, seconds })).toSorted((a, b) => b.seconds - a.seconds)
/** Several days as one. */
export function together(log: UsageLog, now: number, days: number): Record<string, number> {
  const sum: Record<string, number> = {}
  for (let i = 0; i < days; i++) for (const [app, s] of Object.entries(log[dayKey(now, i)] ?? {})) sum[app] = (sum[app] ?? 0) + s
  return sum
}
export function spoken(seconds: number): string {
  const m = Math.round(seconds / 60)
  if (m < 1) return 'less than a minute'
  const part = (n: number, one: string) => n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : []
  return [...part(Math.floor(m / 60), 'hour'), ...part(m % 60, 'minute')].join(' and ')
}
export const short = (seconds: number): string => { const m = Math.round(seconds / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min` }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const setLimit = (all: readonly Limit[], app: string, minutes: number | null): Limit[] => [...all.filter((l) => !same(l.app, app)), ...(minutes ? [{ app, minutes }] : [])].slice(-MAX_LIMITS)
/** Limits that have been reached today. */
export const reached = (limits: readonly Limit[], day: Record<string, number> | undefined): Limit[] => limits.filter((l) => (l.app === '*' ? total(day) : Object.entries(day ?? {}).find(([a]) => same(a, l.app))?.[1] ?? 0) >= l.minutes * 60)
/** Finds a program the user has used by the name they say. */
export function findApp(log: UsageLog, said: string): string | null {
  const clean = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const q = clean(said)
  if (!q) return null
  const names = [...new Set(Object.values(log).flatMap((d) => Object.keys(d)))]
  return names.find((n) => clean(n) === q) ?? names.find((n) => ` ${clean(n)} `.includes(` ${q} `)) ?? null
}

/** A day in one or two spoken sentences. */
export function sayUsage(day: Record<string, number> | undefined, when: string): string {
  const all = ranked(day)
  if (total(day) < 60) return `I have counted no screen time ${when}.`
  const top = all.filter((a) => a.seconds >= 60).slice(0, 3).map((a) => `${spoken(a.seconds)} in ${a.app}`)
  return `You were at the computer for ${spoken(total(day))} ${when}${top.length ? `: ${top.length > 1 ? `${top.slice(0, -1).join(', ')} and ${top.at(-1)}` : top[0]}` : ''}.`
}
