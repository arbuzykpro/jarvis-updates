import { nextDue } from '../shared/repeat'
import type { Reminder, Workflow } from '../shared/types'
import type { DataStore } from './data'

interface Hooks {
  /** Shown by the operating system, also while the window is hidden. */
  notify: (title: string, body: string) => void
  announce: (line: string, reminder: Reminder) => void
  /** Starts a workflow. Returns false when JARVIS is busy, and it is tried again. */
  run: (workflow: Workflow) => boolean
  address: () => string
}
/** A workflow missed by more than this, because the computer was off, waits for its next day. */
const TOO_LATE = 2 * 3_600_000

/** Whether a scheduled workflow should start now. */
export function isDue(w: Workflow, now: number): boolean {
  if (!w.schedule) return false
  const [hours, minutes] = w.schedule.time.split(':').map(Number)
  const today = new Date(now)
  const at = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hours, minutes).getTime()
  const weekend = today.getDay() === 0 || today.getDay() === 6
  return now >= at && now - at < TOO_LATE && (w.lastRun ?? 0) < at && !(w.schedule.repeat === 'weekdays' && weekend)
}

/** One round: everything that has come due by now. */
export function checkDue(data: DataStore, hooks: Hooks, now = Date.now()): void {
  const due = data.reminders.get().filter((r) => !(r.dueAt > now))
  if (due.length) {
    const ids = new Set(due.map((d) => d.id))
    // Saved first, so that nothing rings twice.
    data.reminders.update((all) => all.flatMap((r) => !ids.has(r.id) ? [r] : r.repeat && Number.isFinite(r.dueAt) ? [{ ...r, dueAt: nextDue(r.dueAt, r.repeat, now) }] : []))
    for (const r of due) {
      const late = now - r.dueAt > 120_000
      const plain = r.kind === 'timer' && r.text === 'timer'
      data.lastDue = plain ? 'Timer' : r.text
      const you = hooks.address()
      try { hooks.notify(r.kind === 'timer' ? 'Timer finished' : 'Reminder', plain ? 'Time is up.' : r.text) } catch { /* spoken all the same */ }
      hooks.announce(r.kind === 'timer'
        ? `${plain ? 'Your timer' : `The timer for ${r.text}`} ${late ? 'finished while I was away' : 'has finished'}, ${you}.`
        : `${late ? 'This came due while I was away' : 'A reminder'}, ${you}: ${r.text.replace(/[.!?]$/, '')}.`, r)
    }
  }
  const next = data.workflows.get().find((w) => isDue(w, now))
  if (next && hooks.run(next)) data.workflows.update((all) => all.map((w) => (w.id === next.id ? { ...w, lastRun: now } : w)))
}

/** Checks once a second, so reminders survive restarts and sleep. */
export function startReminders(data: DataStore, hooks: Hooks): void {
  setInterval(() => {
    try { checkDue(data, hooks) } catch (error) { console.error('[reminders]', (error as Error).message) }
  }, 1000)
}
