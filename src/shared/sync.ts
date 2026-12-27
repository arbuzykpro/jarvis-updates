import type { Habit } from './habits'
import type { Memory, Note, Reminder, Todo, Workflow } from './types'

export const LISTS = ['memories', 'notes', 'todos', 'reminders', 'workflows', 'habits'] as const
export type ListName = (typeof LISTS)[number]
export interface Lists { memories: Memory[]; notes: Note[]; todos: Todo[]; reminders: Reminder[]; workflows: Workflow[]; habits: Habit[] }
type Item = { id: string }
/** One change. Without an item the entry is deleted. Applying the same change twice does no harm. */
export interface Op { list: ListName; id: string; item?: Item }

export const emptyLists = (): Lists => ({ memories: [], notes: [], todos: [], reminders: [], workflows: [], habits: [] })

export function applyOps(lists: Lists, ops: Op[]): Lists {
  const out: Record<ListName, Item[]> = { ...lists }
  for (const { list, id, item } of ops) {
    const at = out[list].findIndex((i) => i.id === id)
    if (!item) out[list] = out[list].filter((i) => i.id !== id)
    else out[list] = at < 0 ? [...out[list], item] : out[list].with(at, item)
  }
  return out as unknown as Lists
}

/** What changed between two versions of a list. */
export function changes(list: ListName, before: Item[], after: Item[]): Op[] {
  const old = new Map(before.map((i) => [i.id, i]))
  const now = new Set(after.map((i) => i.id))
  return [
    ...after.filter((i) => old.get(i.id) !== i && JSON.stringify(old.get(i.id)) !== JSON.stringify(i)).map((item) => ({ list, id: item.id, item })),
    ...before.filter((i) => !now.has(i.id)).map(({ id }) => ({ list, id }))
  ]
}
/** Keeps only the newest change of each entry. */
export const compact = (ops: Op[]): Op[] => [...new Map(ops.map((o) => [`${o.list}/${o.id}`, o])).values()]
