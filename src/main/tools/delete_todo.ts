import { z } from 'zod'
import { findByText } from '../data'
import { defineTool, NeedsConfirmation } from '../toolbox'

export default defineTool({
  name: 'delete_todo',
  description: 'Delete a to-do item. Needs confirmation. To tick one off, use complete_todo.',
  input: z.object({ which: z.string().min(1).max(300).describe('Its id or some of its text, or "all"') }),
  async run({ which }, { data }) {
    const all = data.todos.get()
    const chosen = which.trim().toLowerCase() === 'all' ? all : findByText<{ id: string; text: string }>(all, which)
    if (!chosen.length) throw new Error('No to-do item matches that.')
    const ids = new Set(chosen.map((c) => c.id))
    return new NeedsConfirmation(`Delete ${chosen.length} to-do item${chosen.length > 1 ? 's' : ''}: ${chosen.slice(0, 5).map((c) => c.text).join('; ')}`, async () => {
      data.todos.update((items) => items.filter((i) => !ids.has(i.id)))
      return { deleted: chosen.length }
    })
  }
})
