import { doneOn, streak, type Habit } from './habits'

interface Task { text: string; done: boolean; doneAt?: number; dueAt?: number }
interface Facts { now: number; address: string; todos: Task[]; reminders: { text: string; dueAt: number; kind: string }[]; habits: Habit[]; /** The calendar, when there is one. */ events?: { title: string; start: number; allDay: boolean }[] | null }

/** Ticks a task off, or back on, and keeps when that was. */
export function ticked<T extends Task>(t: T, done: boolean, now = Date.now()): T {
  const { doneAt: _, ...rest } = t
  return { ...rest, done, ...(done ? { doneAt: now } : {}) } as T
}

const list = (items: string[], most = 4): string => {
  const shown = items.slice(0, most)
  if (items.length > most) return `${shown.join(', ')} and ${items.length - most} more`
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown.join('')
}
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** A spoken look back at today and ahead to tomorrow, made from real data. It needs no AI key. */
export function review({ now, address, todos, reminders, habits, events }: Facts): string {
  const today = new Date(now).setHours(0, 0, 0, 0)
  const tomorrow = new Date(today).setDate(new Date(today).getDate() + 1)
  const after = new Date(today).setDate(new Date(today).getDate() + 2)
  const time = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })
  const lines = [`Here is your day, ${address}.`]
  const finished = todos.filter((t) => t.done && t.doneAt && t.doneAt >= today && t.doneAt <= now)
  lines.push(finished.length ? `You finished ${count(finished.length, 'task')}: ${list(finished.map((t) => t.text))}.` : 'You ticked off no tasks today.')
  const open = todos.filter((t) => !t.done)
  const late = open.filter((t) => t.dueAt && t.dueAt < tomorrow)
  if (open.length) lines.push(`${count(open.length, 'task')} ${open.length === 1 ? 'is' : 'are'} still open${late.length ? `, and ${late.length === 1 ? 'one was' : `${late.length} were`} due by today: ${list(late.map((t) => t.text))}` : `: ${list(open.toReversed().map((t) => t.text), 3)}`}.`)
  else lines.push('Your to-do list is clear.')
  if (habits.length) {
    const kept = habits.filter((h) => doneOn(h, now))
    const left = habits.filter((h) => !doneOn(h, now))
    if (kept.length) lines.push(`Habits kept today: ${list(kept.map((h) => h.text))}.`)
    const risk = left.filter((h) => streak(h, now) > 1).toSorted((a, b) => streak(b, now) - streak(a, now))[0]
    if (left.length) lines.push(`Still to do: ${list(left.map((h) => h.text))}${risk ? `. ${risk.text} would end a streak of ${streak(risk, now)} days` : ''}.`)
  }
  const ahead = [
    ...(events ?? []).filter((e) => e.start >= tomorrow && e.start < after).map((e) => ({ at: e.allDay ? 0 : e.start, text: e.title })),
    ...reminders.filter((r) => r.kind === 'reminder' && r.dueAt >= tomorrow && r.dueAt < after).map((r) => ({ at: r.dueAt, text: r.text })),
    ...open.filter((t) => t.dueAt && t.dueAt >= tomorrow && t.dueAt < after).map((t) => ({ at: 0, text: `${t.text}, which is due` }))
  ].toSorted((a, b) => a.at - b.at)
  lines.push(ahead.length ? `Tomorrow: ${list(ahead.map((a) => `${a.text}${a.at ? ` at ${time(a.at)}` : ''}`), 5)}.` : 'Nothing is planned for tomorrow.')
  return lines.join(' ')
}
