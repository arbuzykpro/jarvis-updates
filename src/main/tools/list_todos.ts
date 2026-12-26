import { z } from 'zod'
import { findByText } from '../data'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'list_todos',
  description: 'Read the saved todos, optionally only those that match a search.',
  input: z.object({ search: z.string().max(200).optional() }),
  async run({ search }, { data }) {
    const all = data.todos.get()
    return (search ? findByText(all, search) : all).slice(-40).map(({ createdAt: _, dueAt, ...t }) => ({ ...t, ...(dueAt ? { due: new Date(dueAt).toDateString(), overdue: !t.done && dueAt < Date.now() } : {}) }))
  }
})
