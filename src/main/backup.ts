import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { REPEATS } from '../shared/repeat'
import { LOG_KEY } from '../shared/habits'
import type { DataStore } from './data'

const id = z.string().min(1).max(60)
const time = z.number().finite()
const PARTS = {
  memories: z.array(z.object({ id, text: z.string().max(4000), createdAt: time })),
  notes: z.array(z.object({ id, text: z.string().max(20_000), createdAt: time })),
  todos: z.array(z.object({ id, text: z.string().max(4000), done: z.boolean(), createdAt: time, dueAt: time.optional(), doneAt: time.optional() })),
  reminders: z.array(z.object({ id, kind: z.enum(['timer', 'reminder']), text: z.string().max(1000), dueAt: time, repeat: z.enum(REPEATS).optional() })),
  workflows: z.array(z.object({ id, name: z.string().max(200), say: z.array(z.string().max(60)).max(20).optional(), steps: z.array(z.string().max(2000)).max(50), schedule: z.object({ time: z.string().regex(/^\d\d:\d\d$/), repeat: z.enum(['daily', 'weekdays']) }).optional(), lastRun: time.optional() })),
  // Backups from before version 1.8.0 have no habits.
  habits: z.array(z.object({ id, text: z.string().max(300), createdAt: time, log: z.record(z.string().regex(LOG_KEY), z.number().int().min(0).max(99)) })).optional(),
  conversation: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(100_000), at: time.optional() }))
}
const file = z.object({ app: z.literal('JARVIS'), data: z.object(PARTS) })
export type Backup = z.infer<typeof file>['data']

/** Everything the user has collected. Keys are left out on purpose. */
export function makeBackup(data: DataStore): string {
  const parts = Object.fromEntries((Object.keys(PARTS) as (keyof Backup)[]).map((name) => [name, data[name].get()]))
  return JSON.stringify({ app: 'JARVIS', savedAt: new Date().toISOString(), data: parts }, null, 2)
}

/** Returns null when the text is not a complete JARVIS backup. */
export function readBackup(text: string): Backup | null {
  try { return file.parse(JSON.parse(text)).data } catch { return null }
}

/** Replaces the current data, after keeping a copy of it. Returns where that copy is. */
export function restoreBackup(backup: Backup, data: DataStore, dir: string): string {
  const folder = join(dir, 'backups')
  mkdirSync(folder, { recursive: true })
  const copy = join(folder, `before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  writeFileSync(copy, makeBackup(data), { mode: 0o600 })
  data.memories.set(backup.memories)
  data.notes.set(backup.notes)
  data.todos.set(backup.todos)
  data.reminders.set(backup.reminders)
  // A schedule from an old backup must not start at once.
  data.workflows.set(backup.workflows.map((w) => (w.schedule ? { ...w, lastRun: Date.now() } : w)))
  if (backup.habits) data.habits.set(backup.habits)
  data.conversation.set(backup.conversation)
  return copy
}

/** What JARVIS keeps beside the lists. It is emptied while he runs, or it would be saved again. */
export interface Extras { alerts: { clear(): void }; files: { clear(): void }; desk: { close(): void }; screenTime?: { clear(): void }; clips?: { clear(): void } }

/** Deletes everything the user has collected, with the copies JARVIS made by himself. Backups the user saved are theirs. */
export function clearData(data: DataStore, dir: string, { alerts, files, desk, screenTime, clips }: Extras): void {
  data.clear()
  alerts.clear()
  files.clear()
  desk.close()
  screenTime?.clear()
  clips?.clear()
  const folder = join(dir, 'backups')
  let copies: string[] = []
  try { copies = readdirSync(folder) } catch { /* there never was a restore */ }
  for (const name of copies) if (/^before-restore-.*\.json$/.test(name)) rmSync(join(folder, name), { force: true })
  for (const name of readdirSync(dir)) if (/^(?:memories|notes|todos|reminders|conversation|workflows|agent-runs|suggestions|habits|alerts|outbox|screen-time|clips)\.json\.corrupt-\d+$/.test(name)) rmSync(join(dir, name), { force: true })
}
