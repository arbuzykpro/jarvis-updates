import { z } from 'zod'
import { findByText } from '../data'
import { defineTool, NeedsConfirmation } from '../toolbox'

export default defineTool({
  name: 'forget',
  description: 'Delete something from long-term memory. Needs confirmation.',
  input: z.object({ which: z.string().min(1).max(300).describe('Its id or some of its text, or "all"') }),
  async run({ which }, { data }) {
    const all = data.memories.get()
    const chosen = which.trim().toLowerCase() === 'all' ? all : findByText<{ id: string; text: string }>(all, which)
    if (!chosen.length) throw new Error('No memory entry matches that.')
    const ids = new Set(chosen.map((c) => c.id))
    return new NeedsConfirmation(`Delete ${chosen.length} memory entry${chosen.length > 1 ? ' matches' : ''}: ${chosen.slice(0, 5).map((c) => c.text).join('; ')}`, async () => {
      data.memories.update((items) => items.filter((i) => !ids.has(i.id)))
      return { deleted: chosen.length }
    })
  }
})
