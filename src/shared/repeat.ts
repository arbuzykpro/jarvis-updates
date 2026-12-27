export const REPEATS = ['daily', 'weekdays', 'weekly'] as const
export type Repeat = (typeof REPEATS)[number]
export const REPEAT_NAMES: Record<Repeat, string> = { daily: 'Every day', weekdays: 'Weekdays', weekly: 'Every week' }

const weekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6

/** The next time after `now`. It moves by calendar days, so 08:00 stays 08:00 when the clocks change. */
export function nextDue(dueAt: number, repeat: Repeat, now: number): number {
  const first = new Date(dueAt)
  const step = repeat === 'weekly' ? 7 : 1
  // Start close to now, so a computer that was off for months does not count every day.
  let n = Math.max(1, Math.floor((now - dueAt) / 86_400_000 / step) - 1)
  for (;; n++) {
    const next = new Date(first.getFullYear(), first.getMonth(), first.getDate() + n * step, first.getHours(), first.getMinutes(), first.getSeconds())
    if (next.getTime() > now && next.getTime() > dueAt && !(repeat === 'weekdays' && weekend(next))) return next.getTime()
  }
}

/** Whether a repeating entry also falls on this day. */
export function occursOn(dueAt: number, repeat: Repeat | undefined, day: number): boolean {
  const from = new Date(dueAt)
  const on = new Date(day)
  if (from.toDateString() === on.toDateString()) return true
  if (!repeat || day < dueAt) return false
  return repeat === 'daily' || (repeat === 'weekdays' ? !weekend(on) : from.getDay() === on.getDay())
}
