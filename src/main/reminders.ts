import { Notification } from 'electron'
import type { DataStore } from './data'

/** Checks once a second, so reminders survive restarts and sleep. */
export function startReminders(data: DataStore, announce: (line: string) => void, address: () => string): () => void {
  const timer = setInterval(() => {
    const now = Date.now()
    const due = data.reminders.get().filter((r) => r.dueAt <= now)
    if (!due.length) return
    const ids = new Set(due.map((d) => d.id))
    data.reminders.update((all) => all.filter((r) => !ids.has(r.id)))
    for (const r of due) {
      const late = now - r.dueAt > 120_000
      const plain = r.kind === 'timer' && r.text === 'timer'
      if (Notification.isSupported()) new Notification({ title: r.kind === 'timer' ? 'Timer finished' : 'Reminder', body: plain ? 'Time is up.' : r.text }).show()
      announce(r.kind === 'timer'
        ? `${plain ? 'Your timer' : `The timer for ${r.text}`} ${late ? 'finished while I was away' : 'has finished'}, ${address()}.`
        : `${late ? 'This came due while I was away' : 'A reminder'}, ${address()}: ${r.text}.`)
    }
  }, 1000)
  return () => clearInterval(timer)
}
