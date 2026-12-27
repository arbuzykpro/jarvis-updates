import { z } from 'zod'
import { ticked } from '../../shared/review'
import { findByText } from '../data'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'complete_todo',
  description: 'Mark a to-do item as done, or not done.',
  input: z.object({ which: z.string().min(1).max(300).describe('Its id or some of its text'), done: z.boolean().optional() }),
  async run({ which, done = true }, { data }) {
    const matches = findByText(data.todos.get(), which)
    if (!matches.length) throw new Error('No to-do item matches that.')
    if (matches.length > 1) return { ambiguous: matches }
    data.todos.update((all) => all.map((t) => (t.id === matches[0]!.id ? ticked(t, done) : t)))
    return { ok: true, text: matches[0]!.text, done }
  }
})
