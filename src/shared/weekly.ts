import { doneOn, type Habit } from './habits'
import { dayKey, ranked, spoken, total, type UsageLog } from './usage'

export interface FocusEntry { at: number; minutes: number }
interface Facts { now: number; address: string; todos: { text: string; done: boolean; doneAt?: number }[]; habits: Habit[]; focus: FocusEntry[]; usage: UsageLog | null }
export interface Week {
  /** The last seven days, the oldest first, today at the end. */
  days: { key: string; screen: number; tasks: number; habits: number; focus: number }[]
  screen: [number, number]; tasks: [number, number]; focus: [number, number]
  /** Habits kept, in percent of all that could have been. Null without habits. */
  habits: [number | null, number | null]
  top: { app: string; seconds: number }[]
  finished: string[]
}

/** The last seven days beside the seven before. */
export function week({ now, todos, habits, focus, usage }: Omit<Facts, 'address'>): Week {
  const midnight = (back: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d.getTime() }
  const day = (back: number) => {
    const from = midnight(back), to = midnight(back - 1), noon = from + 43_200_000, on = habits.filter((h) => h.createdAt < to)
    return {
      key: dayKey(now, back), screen: total(usage?.[dayKey(now, back)]), possible: on.length,
      tasks: todos.filter((t) => t.done && t.doneAt && t.doneAt >= from && t.doneAt < to).length,
      habits: on.filter((h) => doneOn(h, noon)).length,
      focus: focus.filter((f) => f.at >= from && f.at < to).reduce((n, f) => n + f.minutes, 0)
    }
  }
  const all = Array.from({ length: 14 }, (_, i) => day(13 - i)), before = all.slice(0, 7), last = all.slice(7)
  const sum = (d: typeof all, what: 'screen' | 'tasks' | 'focus' | 'habits' | 'possible') => d.reduce((n, x) => n + x[what], 0)
  const two = (what: 'screen' | 'tasks' | 'focus'): [number, number] => [sum(last, what), sum(before, what)]
  const kept = (d: typeof all) => sum(d, 'possible') ? Math.round(100 * sum(d, 'habits') / sum(d, 'possible')) : null
  const apps: Record<string, number> = {}
  for (const { key } of last) for (const { app, seconds } of ranked(usage?.[key])) apps[app] = (apps[app] ?? 0) + seconds
  return { days: last.map(({ possible: _, ...d }) => d), screen: two('screen'), tasks: two('tasks'), focus: two('focus'), habits: [kept(last), kept(before)], top: ranked(apps).filter((a) => a.seconds >= 60).slice(0, 5), finished: todos.filter((t) => t.done && t.doneAt && t.doneAt >= midnight(6)).map((t) => t.text).slice(-8) }
}
/** "20% more than the week before". Nothing when there is nothing to compare with. */
export function compared([now, before]: [number, number]): string {
  if (!before) return ''
  const p = Math.round(100 * (now - before) / before)
  return Math.abs(p) < 5 ? 'about the same as the week before' : `${Math.abs(p)}% ${p > 0 ? 'more' : 'less'} than the week before`
}
const n = (x: number, one: string) => `${x} ${one}${x === 1 ? '' : 's'}`
export function sayWeek(f: Facts): string {
  const w = week(f), extra = (p: [number, number]) => { const c = compared(p); return c ? `, ${c}` : '' }
  const lines = [`Here is your week, ${f.address}.`]
  if (w.screen[0] >= 60) lines.push(`You were at the computer for ${spoken(w.screen[0])}${extra(w.screen)}.${w.top[0] ? ` Most of it was ${w.top[0].app}, with ${spoken(w.top[0].seconds)}.` : ''}`)
  lines.push(w.tasks[0] ? `You finished ${n(w.tasks[0], 'task')}${extra(w.tasks)}.` : 'You ticked off no tasks.')
  if (w.habits[0] !== null) lines.push(`You kept your habits ${w.habits[0]}% of the time${w.habits[1] !== null && w.habits[1] !== w.habits[0] ? `, after ${w.habits[1]}% the week before` : ''}.`)
  if (w.focus[0]) lines.push(`You focused for ${spoken(w.focus[0] * 60)}${extra(w.focus)}.`)
  const best = w.days.toSorted((a, b) => b.tasks * 30 + b.focus + b.habits * 10 - (a.tasks * 30 + a.focus + a.habits * 10))[0]!
  if (best.tasks + best.focus + best.habits > 0) lines.push(`Your best day was ${new Date(`${best.key}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })}.`)
  return lines.join(' ')
}
