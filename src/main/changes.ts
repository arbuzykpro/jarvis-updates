import type { Change } from '../shared/types'
import { usablePhrase } from '../shared/routine'
import { logged } from '../shared/habits'
import { ticked } from '../shared/review'
import type { Agents } from './agents'
import { newId, type DataStore } from './data'

const without = (id: string) => <T extends { id: string }>(all: T[]): T[] => all.filter((x) => x.id !== id)
/** Replaces the entry with this id, or adds a new one. */
const put = <T extends { id: string }>(all: T[], item: T): T[] => all.some((x) => x.id === item.id) ? all.map((x) => (x.id === item.id ? { ...x, ...item } : x)) : [...all, item]

/** Carries out one change from a tab. Returns a reason when it is not possible. */
export function applyChange(c: Change, data: DataStore, agents: Pick<Agents, 'start' | 'stop'>, setTool: (name: string, on: boolean) => void, clearUsage: () => void = () => {}, undo: (project: string) => string | null = () => null): string | null {
  const createdAt = Date.now()
  switch (c.do) {
    case 'todo.add': data.todos.update((all) => [...all, { id: newId(), text: c.text, done: false, createdAt, ...(c.dueAt ? { dueAt: c.dueAt } : {}) }]); break
    case 'todo.set': data.todos.update((all) => all.map((t) => (t.id === c.id ? ticked(t, c.done) : t))); break
    case 'todo.delete': data.todos.update(without(c.id)); break
    case 'reminder.add':
      if (c.dueAt <= createdAt) return 'That time has already passed.'
      data.addReminder(c.text, c.dueAt, c.repeat)
      break
    case 'reminder.delete': data.reminders.update(without(c.id)); break
    case 'memory.add': data.addMemory(c.text); break
    case 'memory.delete': data.memories.update(without(c.id)); break
    case 'suggestion.keep': data.decide(c.id, true); break
    case 'suggestion.drop': data.decide(c.id, false); break
    case 'note.save': data.notes.update((all) => put(all, { id: c.id ?? newId(), text: c.text, createdAt })); break
    case 'note.delete': data.notes.update(without(c.id)); break
    // Counted as run just now, so a time that has passed today first applies tomorrow.
    case 'workflow.save':
      if (c.say?.some((p) => !usablePhrase(p))) return 'That phrase is too short or already has a meaning. Choose another one.'
      data.workflows.update((all) => put(all, { id: c.id ?? newId(), name: c.name, say: c.say?.length ? c.say : undefined, steps: c.steps, schedule: c.schedule, lastRun: c.schedule ? createdAt : undefined }))
      break
    case 'workflow.delete': data.workflows.update(without(c.id)); break
    case 'habit.add':
      if (data.habits.get().some((h) => h.text.toLowerCase() === c.text.toLowerCase())) return 'You already track that.'
      if (data.habits.get().length >= 30) return 'That is enough habits for one person. Delete one first.'
      data.habits.update((all) => [...all, { id: newId(), text: c.text, createdAt, log: {} }])
      break
    case 'habit.log': data.habits.update((all) => all.map((h) => (h.id === c.id ? logged(h, c.by, createdAt) : h))); break
    case 'habit.delete': data.habits.update(without(c.id)); break
    case 'conversation.clear': data.conversation.set([]); break
    case 'usage.clear': clearUsage(); break
    case 'agent.run': return agents.start(c.id, c.task)
    case 'agent.stop': agents.stop(c.id); break
    case 'rule.save': return data.saveRule(c.rule)
    case 'rule.delete': data.rules.update(without(c.id)); break
    case 'project.undo': return undo(c.id)
    // Carried out before it gets here, because Windows takes a moment.
    case 'project.delete': break
    case 'tool.set': setTool(c.id, c.on); break
  }
  return null
}
