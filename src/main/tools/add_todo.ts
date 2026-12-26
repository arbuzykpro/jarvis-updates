import { z } from 'zod'
import { newId } from '../data'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'add_todo',
  description: 'Add an item to the to-do list, with a due date if one was given.',
  input: z.object({ text: z.string().min(1).max(2000), due: z.string().regex(/^\d{4}-\d\d-\d\d$/).optional().describe('YYYY-MM-DD') }),
  async run({ text, due }, { data }) {
    const dueAt = due ? new Date(`${due}T23:59:00`).getTime() : NaN
    const item = { id: newId(), text, done: false, createdAt: Date.now(), ...(Number.isFinite(dueAt) ? { dueAt } : {}) }
    data.todos.update((all) => [...all, item])
    return { ok: true, id: item.id }
  }
})
