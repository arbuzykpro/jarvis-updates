import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { ChatLine, Memory, Note, Reminder, Suggestion, Todo, Workflow } from '../shared/types'
import type { Repeat } from '../shared/repeat'
import type { Habit } from '../shared/habits'
import { MAX_RULES, sayRule, type Rule, type RuleInput } from '../shared/rules'
import type { FocusEntry } from '../shared/weekly'
import { JsonFile } from './store'

export interface AgentRun { agent: string; task: string; result: string; ok: boolean; steps: string[]; at: number; /** What was built, in the folder for projects. */ folder?: string; files?: string[]; /** What was found out for it, and the addresses that searches returned. */ facts?: string; sources?: string[] }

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
  readonly habits: JsonFile<Habit[]>
  readonly agentRuns: JsonFile<AgentRun[]>
  readonly suggestions: JsonFile<Suggestion[]>
  readonly rules: JsonFile<Rule[]>
  readonly focusLog: JsonFile<FocusEntry[]>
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
    this.habits = list('habits')
    this.agentRuns = list('agent-runs')
    this.suggestions = list('suggestions')
    this.rules = list('rules')
    this.focusLog = list('focus-log')
  }
  /** Back to how JARVIS was on the first day. */
  clear(): void {
    for (const list of [this.memories, this.notes, this.todos, this.reminders, this.conversation, this.agentRuns, this.suggestions, this.habits, this.rules, this.focusLog]) list.set([])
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
  /** Keeps a fact for the user to decide on. False when it is known, was turned down, or looks like a secret. */
  suggest(text: string, replaces?: string): boolean {
    if (SECRET.test(text)) return false
    const old = replaces ? this.memories.get().find((m) => m.text.toLowerCase() === replaces.trim().toLowerCase()) : undefined
    if ([...this.memories.get(), ...this.suggestions.get()].some((m) => m !== old && alike(m.text, text))) return false
    if (this.suggestions.get().filter((s) => !s.dropped).length >= 10) return false
    this.suggestions.update((all) => [...all, { id: newId(), text, createdAt: Date.now(), ...(old ? { replaces: old.id } : {}) }].slice(-200))
    return true
  }
  /** Only the user can call this, with a button. */
  decide(id: string, keep: boolean): void {
    const found = this.suggestions.get().find((s) => s.id === id && !s.dropped)
    if (!found) return
    if (!keep) { this.suggestions.update((all) => all.map((s) => (s.id === id ? { ...s, dropped: true } : s))); return }
    if (found.replaces) this.memories.update((all) => all.filter((m) => m.id !== found.replaces))
    this.addMemory(found.text)
    this.suggestions.update((all) => all.filter((s) => s.id !== id))
  }
  addReminder(text: string, dueAt: number, repeat?: Repeat): Reminder {
    const reminder: Reminder = { id: newId(), kind: 'reminder', text, dueAt, ...(repeat ? { repeat } : {}) }
    this.reminders.update((all) => [...all, reminder])
    return reminder
  }
  /** Returns a reason when it is not possible. */
  saveRule(rule: RuleInput): string | null {
    const all = this.rules.get()
    if (!rule.id && all.length >= MAX_RULES) return `There are ${MAX_RULES} rules already. Delete one first.`
    if (!rule.id && all.some((r) => sayRule(r).toLowerCase() === sayRule(rule).toLowerCase())) return 'That rule exists already.'
    const made: Rule = { ...rule, id: rule.id ?? newId() }
    this.rules.set(all.some((r) => r.id === made.id) ? all.map((r) => (r.id === made.id ? made : r)) : [...all, made])
    return null
  }
  addLines(...lines: ChatLine[]): void {
    this.conversation.update((all) => [...all, ...lines.map((l) => ({ at: Date.now(), ...l }))].slice(-HISTORY_LIMIT))
  }
}

const SECRET = /pass(?:word|code|phrase)|\bpin\b|\bcvv\b|api.?key|secret|token|card number|iban|\d[\d -]{6,}\d/i
const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter((w) => !/^(?:the|a|an|is|has|have|user|my|their|his|her|they|he|she|i|and|to|in|of|called|named)$/.test(w)) ?? [])
/** Nearly the same fact in other words. */
function alike(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)]
  const both = [...x].filter((w) => y.has(w)).length
  return both > 0 && both / Math.max(x.size, y.size) > 0.79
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
