import type { Habit } from '../shared/habits'
import type { Agent, FeedItem, HudData, Reminder, Todo, UpdateStatus } from '../shared/types'

export interface Facts {
  suggestions?: number
  now: number; todos: Todo[]; reminders: Reminder[]; habits?: Habit[]; agents: Agent[]; update: UpdateStatus
  cpu: number; ram: number; disk: number; diskFreeGb: number; online: boolean
  weather: HudData['weather']; missing: string[]; declined: string[]
}

const DAY = 86_400_000
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function inWords(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  return minutes < 60 ? `In ${minutes} min` : minutes < 1440 ? `In ${Math.floor(minutes / 60)}h ${minutes % 60}m` : `In ${plural(Math.round(minutes / 1440), 'day')}`
}

/** What deserves attention, most urgent first. Every line comes from real data. */
export function buildFeed(f: Facts): FeedItem[] {
  const urgent: FeedItem[] = []
  const normal: FeedItem[] = []
  const open = f.todos.filter((t) => !t.done)
  const overdue = open.filter((t) => t.dueAt && t.dueAt < f.now)
  const soon = open.filter((t) => t.dueAt && t.dueAt >= f.now && t.dueAt < f.now + DAY)
  const at = (ms: number) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })

  if (!f.online) urgent.push({ icon: 'wifi', title: 'This computer is offline', sub: 'AI and voice need a connection', tag: 'WARN', tone: 'amber', act: 'view:system' })
  for (const name of f.declined) urgent.push({ icon: 'triangle-alert', title: name, sub: 'Check it in Settings', tag: 'WARN', tone: 'amber', act: 'settings:keys' })
  if (f.missing.length) urgent.push({ icon: 'triangle-alert', title: `Still needed: ${f.missing.join(', ')}`, sub: 'Open Settings', tag: 'WARN', tone: 'amber', act: 'settings:keys' })
  if (f.update.state === 'ready') urgent.push({ icon: 'refresh-cw', title: `Version ${f.update.next} is ready`, sub: 'Restart to finish', tag: 'INFO', tone: 'cyan', act: 'view:system' })
  if (overdue.length) urgent.push({ icon: 'list-x', title: `${plural(overdue.length, 'task')} overdue`, sub: overdue[0]!.text, tag: '', tone: 'red', act: 'view:tasks' })
  if (f.disk > 92) urgent.push({ icon: 'triangle-alert', title: `Disk is ${f.disk}% full`, sub: `${f.diskFreeGb} GB free`, tag: 'WARN', tone: 'amber', act: 'view:system' })
  if (f.ram > 92) urgent.push({ icon: 'triangle-alert', title: `Memory is ${f.ram}% full`, sub: 'Closing a program would help', tag: 'WARN', tone: 'amber', act: 'view:system' })

  for (const r of f.reminders.toSorted((a, b) => a.dueAt - b.dueAt).slice(0, 2)) normal.push({ icon: 'bell', title: r.text === 'timer' ? 'Timer running' : r.text, sub: r.dueAt - f.now < DAY ? inWords(r.dueAt - f.now) : at(r.dueAt), tag: 'INFO', tone: 'cyan', act: 'view:calendar' })
  for (const t of soon.slice(0, 2)) normal.push({ icon: 'calendar', title: t.text, sub: 'Due within a day', tag: 'INFO', tone: 'cyan', act: 'view:tasks' })
  for (const a of f.agents.filter((x) => x.status === 'working' || (x.at && f.now - x.at < DAY / 2)).toSorted((x, y) => y.at - x.at).slice(0, 2)) {
    normal.push({ icon: 'bot', title: a.task, sub: `${a.name}: ${a.status === 'working' ? 'working' : a.status === 'done' ? 'finished' : 'did not finish'}`, tag: a.status === 'working' ? 'LIVE' : 'INFO', tone: a.status === 'failed' ? 'amber' : 'green', act: `agent:${a.id}` })
  }
  if (f.suggestions) normal.push({ icon: 'brain', title: `${plural(f.suggestions, 'thing')} I could remember`, sub: 'You decide', tag: 'TIP', tone: 'cyan', act: 'view:memory' })
  if (f.weather) normal.push({ icon: 'sun', title: `${Math.round(f.weather.celsius)}°C, ${f.weather.sky}`, sub: f.weather.place, tag: 'LIVE', tone: 'cyan', act: 'view:weather' })
  normal.push(open.length
    ? { icon: 'list-checks', title: `${plural(open.length, 'open task')}`, sub: open.at(-1)!.text, tag: 'INFO', tone: 'green', act: 'view:tasks' }
    : { icon: 'lightbulb', title: 'Your to-do list is clear', sub: 'Add a task', tag: 'TIP', tone: 'green', act: 'view:tasks' })
  normal.push({ icon: 'cpu', title: `CPU usage at ${f.cpu}%`, sub: f.cpu > 85 ? 'High load' : 'Load is normal', tag: 'LIVE', tone: 'green', act: 'view:system' })
  if (f.ram <= 92) normal.push({ icon: 'database', title: `Memory in use: ${f.ram}%`, sub: 'This computer', tag: 'LIVE', tone: 'green', act: 'view:system' })
  if (f.disk <= 92) normal.push({ icon: 'boxes', title: `${f.diskFreeGb} GB of disk space free`, sub: `${f.disk}% in use`, tag: 'LIVE', tone: 'green', act: 'view:system' })
  if (!f.reminders.length) normal.push({ icon: 'lightbulb', title: 'Nothing on the calendar', sub: 'Add a reminder', tag: 'TIP', tone: 'green', act: 'view:calendar' })
  return [...urgent, ...normal]
}

/** A spoken summary made from the same data. It needs no AI key. */
export function briefing(f: Facts, address: string, opening = ''): string {
  const now = new Date(f.now)
  const lines = [`${opening}It is ${now.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })} on ${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${address}.`]
  if (f.weather) lines.push(weatherLine(f.weather))
  const open = f.todos.filter((t) => !t.done)
  const overdue = open.filter((t) => t.dueAt && t.dueAt < f.now)
  lines.push(open.length ? `You have ${plural(open.length, 'open task')}${overdue.length ? `, ${overdue.length} of them overdue` : ''}. ${overdue.length ? 'The most pressing is' : 'The latest is'}: ${(overdue[0] ?? open.at(-1)!).text}.` : 'Your to-do list is clear.')
  const next = f.reminders.toSorted((a, b) => a.dueAt - b.dueAt)[0]
  lines.push(next ? `Next on the calendar: ${next.text}, ${inWords(next.dueAt - f.now).replace(/^In /, 'in ').replace(/(\d+)h (\d+)m/, '$1 hours and $2 minutes').replace(/ min$/, ' minutes')}.` : 'Nothing is on the calendar.')
  lines.push(f.ram > 92 || f.disk > 92 || f.cpu > 90 ? `This computer is under strain: processor at ${f.cpu} percent, memory at ${f.ram} percent, disk ${f.disk} percent full.` : 'The computer is running normally.')
  return lines.join(' ')
}
export const weatherLine = (w: NonNullable<HudData['weather']>): string => `It is ${Math.round(w.celsius)} degrees with ${w.sky} in ${w.place.split(',')[0]}.`
