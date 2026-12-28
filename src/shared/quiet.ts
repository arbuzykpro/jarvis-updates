/** The longest quiet time, in minutes. */
export const MAX_QUIET = 720
export const QUIET_CHOICES = [15, 30, 45, 60, 90, 120, 180, 480] as const

/** "45 min", "1 h" or "1 h 30 min". */
export const lengthText = (minutes: number): string => [Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)} h` : '', minutes % 60 ? `${minutes % 60} min` : ''].filter(Boolean).join(' ')

/** Minutes from now until a clock time such as "15:30", today or tomorrow. Null when it is not a time or too far away. */
export function minutesUntil(clock: string, now: number): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(clock)
  if (!m) return null
  const at = new Date(now)
  at.setHours(Number(m[1]), Number(m[2]), 0, 0)
  if (at.getTime() <= now) at.setDate(at.getDate() + 1)
  const minutes = Math.ceil((at.getTime() - now) / 60_000)
  return minutes <= MAX_QUIET ? minutes : null
}
