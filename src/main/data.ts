import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { ChatLine, Memory, Note, Reminder, Todo, Workflow } from '../shared/types'
import type { Repeat } from '../shared/repeat'
import { JsonFile } from './store'

export interface AgentRun { agent: string; task: string; result: string; ok: boolean; steps: string[]; at: number }

const HISTORY_LIMIT = 400
/** Ready to run, and as editable as the user's own. */
const STARTER_WORKFLOWS: Workflow[] = [
  { id: 'morning', name: 'Morning start', steps: ['Tell me the date and the weather for my city', 'Read my open to-dos, overdue ones first', 'Tell me my reminders for today'] },
  { id: 'wind-down', name: 'Wind down', steps: ['Tell me what is still open on my to-do list', 'Set the volume to 20 percent', 'Remind me tomorrow at 9 in the morning to review my to-do list'] }
]

export class DataStore {
  readonly memories: JsonFile<Memory[]>
  readonly notes: JsonFile<Note[]>
  readonly todos: JsonFile<Todo[]>
  readonly reminders: JsonFile<Reminder[]>
  readonly conversation: JsonFile<ChatLine[]>
  readonly workflows: JsonFile<Workflow[]>
  readonly agentRuns: JsonFile<AgentRun[]>
  /** The reminder that came due last, so it can be snoozed. */
  lastDue = ''
  /** Goes up with every change, so the interface knows when to reload. */
  revision = 0
  constructor(dir: string) {
    const list = <T>(name: string, first: T[] = []) =>
      new JsonFile<T[]>(join(dir, `${name}.json`), first, (raw) => {
        if (!Array.isArray(raw)) throw new Error('not a list')
        return raw as T[]
      }, () => { this.revision++ })
    this.memories = list('memories')
    this.notes = list('notes')
    this.todos = list('todos')
    this.reminders = list('reminders')
    this.conversation = list('conversation')
    this.workflows = list('workflows', STARTER_WORKFLOWS)
    this.agentRuns = list('agent-runs')
  }
  /** Back to how JARVIS was on the first day. */
  clear(): void {
    for (const list of [this.memories, this.notes, this.todos, this.reminders, this.conversation, this.agentRuns]) list.set([])
    this.workflows.set(STARTER_WORKFLOWS)
    this.lastDue = ''
  }
  addMemory(text: string): Memory {
    const same = this.memories.get().find((m) => m.text.toLowerCase() === text.toLowerCase())
    if (same) return same
    const memory = { id: newId(), text, createdAt: Date.now() }
    this.memories.update((all) => [...all, memory])
    return memory
  }
  addReminder(text: string, dueAt: number, repeat?: Repeat): Reminder {
    const reminder: Reminder = { id: newId(), kind: 'reminder', text, dueAt, ...(repeat ? { repeat } : {}) }
    this.reminders.update((all) => [...all, reminder])
    return reminder
  }
  addLines(...lines: ChatLine[]): void {
    this.conversation.update((all) => [...all, ...lines.map((l) => ({ at: Date.now(), ...l }))].slice(-HISTORY_LIMIT))
  }
}

export const newId = (): string => randomUUID().slice(0, 8)

/** Finds the entry whose id or text best matches what the user said. */
export function findByText<T extends { id: string; text: string }>(items: T[], query: string): T[] {
  const q = query.trim().toLowerCase()
  const exact = items.filter((i) => i.id === q || i.text.toLowerCase() === q)
  if (exact.length) return exact
  const contains = items.filter((i) => i.text.toLowerCase().includes(q))
  if (contains.length) return contains
  const words = q.split(/\W+/).filter((w) => w.length > 2)
  return words.length ? items.filter((i) => words.every((w) => i.text.toLowerCase().includes(w))) : []
}
