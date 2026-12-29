export interface Happening { title: string; at: number; end: number; allDay: boolean; place: string }
const DAY = 86_400_000, DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
/** A wall clock is written as if it were UTC, so that counting days never trips over the change to summer time. */
type Wall = number

/** When a clock in that zone shows this time. */
export function fromZone(wall: Wall, zone: string): number {
  const shown = (t: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(t).map((x) => [x.type, Number(x.value)])); return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) }
  try { const first = wall - (shown(wall) - wall); return first - (shown(first) - wall) } catch { return local(wall) }
}
const local = (wall: Wall) => { const d = new Date(wall); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime() }
interface Stamp { wall: Wall; day: boolean; real: (wall: Wall) => number }
function stamp(params: string, value: string): Stamp | null {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value.trim())
  if (!m) return null
  const zone = /TZID="?([^;":]+)/i.exec(params)?.[1]
  return { wall: Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)), day: !m[4], real: m[7] ? (w) => w : zone ? (w) => fromZone(w, zone) : local }
}
const unescape = (s: string) => s.replace(/\\n/gi, ' ').replace(/\\(.)/g, '$1').trim()
const duration = (s: string) => { const m = /P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(s); return m ? (+(m[1] ?? 0) * 7 + +(m[2] ?? 0)) * DAY + +(m[3] ?? 0) * 3_600_000 + +(m[4] ?? 0) * 60_000 : 0 }

function* repeats(start: Wall, rule: Map<string, string>): Generator<Wall> {
  const every = Math.max(1, Number(rule.get('INTERVAL')) || 1), d = new Date(start), clock = start % DAY
  const days = (rule.get('BYDAY') ?? '').split(',').filter(Boolean).map((x) => ({ nth: parseInt(x) || 0, day: DAYS.indexOf(x.slice(-2)) })).filter((x) => x.day >= 0)
  const dates = (rule.get('BYMONTHDAY') ?? '').split(',').map(Number).filter(Boolean)
  for (let i = 0; i < 4000; i++) {
    switch (rule.get('FREQ')) {
      case 'DAILY': { const t = start + i * every * DAY; if (!days.length || days.some((x) => x.day === new Date(t).getUTCDay())) yield t; break }
      case 'WEEKLY': {
        const monday = start - (d.getUTCDay() + 6) % 7 * DAY + i * every * 7 * DAY
        for (const day of (days.length ? days.map((x) => x.day) : [d.getUTCDay()]).map((x) => (x + 6) % 7).sort()) if (monday + day * DAY >= start) yield monday + day * DAY
        break
      }
      case 'MONTHLY': case 'YEARLY': {
        const year = rule.get('FREQ') === 'YEARLY', y = d.getUTCFullYear() + (year ? i * every : 0), m = year ? (Number(rule.get('BYMONTH')) || d.getUTCMonth() + 1) - 1 : d.getUTCMonth() + i * every
        const first = Date.UTC(y, m, 1), length = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), out: number[] = []
        if (days.length) for (const { nth, day } of days) { const all = Array.from({ length }, (_x, n) => n + 1).filter((n) => new Date(first + (n - 1) * DAY).getUTCDay() === day); out.push(...(nth ? [all.at(nth > 0 ? nth - 1 : nth)].filter((x) => x !== undefined) : all)) }
        else for (const n of dates.length ? dates : [d.getUTCDate()]) { const x = n < 0 ? length + 1 + n : n; if (x >= 1 && x <= length) out.push(x) }
        for (const n of out.sort((a, b) => a - b)) if (first + (n - 1) * DAY + clock >= start) yield first + (n - 1) * DAY + clock
        break
      }
      default: yield start; return
    }
  }
}

/** What happens between two moments, from a calendar in the iCal format. */
export function happenings(ics: string, from: number, to: number): Happening[] {
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/), found: (Happening & { uid: string; original: number | null })[] = []
  let event: Map<string, { params: string; value: string }[]> | null = null, inner = 0
  const finish = (e: NonNullable<typeof event>) => {
    const one = (n: string) => e.get(n)?.[0], s = one('DTSTART') && stamp(one('DTSTART')!.params, one('DTSTART')!.value)
    if (!s) return
    const e2 = one('DTEND') && stamp(one('DTEND')!.params, one('DTEND')!.value), long = e2 ? e2.wall - s.wall : one('DURATION') ? duration(one('DURATION')!.value) : s.day ? DAY : 0
    const skip = new Set((e.get('EXDATE') ?? []).flatMap((x) => x.value.split(',').map((v) => stamp(x.params, v)?.wall))), rule = new Map((one('RRULE')?.value ?? '').split(';').map((x) => x.split('=') as [string, string]))
    const until = rule.get('UNTIL') ? stamp('', rule.get('UNTIL')!) : null, count = Number(rule.get('COUNT')) || Infinity, changed = one('RECURRENCE-ID') && stamp(one('RECURRENCE-ID')!.params, one('RECURRENCE-ID')!.value)
    const make = (w: Wall) => ({ uid: one('UID')?.value ?? '', original: changed ? changed.real(changed.wall) : null, title: unescape(one('SUMMARY')?.value ?? '') || 'Busy', place: unescape(one('LOCATION')?.value ?? ''), at: s.real(w), end: s.real(w + long), allDay: s.day })
    if (/CANCELLED/i.test(one('STATUS')?.value ?? '')) { if (changed) found.push({ ...make(s.wall), at: 0, end: 0 }); return }
    let n = 0
    for (const w of one('RRULE') && !changed ? repeats(s.wall, rule) : [s.wall]) {
      if (++n > count || s.real(w) > to || (until && s.real(w) > (until.day ? until.real(until.wall) + DAY - 1 : until.real(until.wall)))) break
      if (skip.has(w)) continue
      if (s.real(w + long) >= from || changed) found.push(make(w))
    }
  }
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { event = new Map(); inner = 0; continue }
    if (!event) continue
    if (line === 'END:VEVENT') { finish(event); event = null; continue }
    if (line.startsWith('BEGIN:')) inner++
    else if (line.startsWith('END:')) inner--
    else if (!inner) { const m = /^([\w-]+)((?:;(?:[^":]|"[^"]*")*)?):(.*)$/.exec(line); if (m) event.set(m[1]!.toUpperCase(), [...(event.get(m[1]!.toUpperCase()) ?? []), { params: m[2]!, value: m[3]! }]) }
  }
  // A single changed day replaces the one the series would give.
  const moved = new Set(found.filter((f) => f.original !== null).map((f) => `${f.uid} ${f.original}`))
  return found.filter((f) => (f.original !== null || !moved.has(`${f.uid} ${f.at}`)) && f.at <= to && f.end >= from && f.at > 0).sort((a, b) => a.at - b.at).map(({ title, at, end, allDay, place }) => ({ title, at, end, allDay, place }))
}
