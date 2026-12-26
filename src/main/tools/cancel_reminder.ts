import { z } from 'zod'
import { findByText } from '../data'
import { defineTool, NeedsConfirmation } from '../toolbox'

export default defineTool({
  name: 'cancel_reminder',
  description: 'Cancel a timer or reminder. Needs confirmation.',
  input: z.object({ which: z.string().min(1).max(300).describe('Its id or some of its text, or "all"') }),
  async run({ which }, { data }) {
    const all = data.reminders.get()
    const chosen = which.trim().toLowerCase() === 'all' ? all : findByText<{ id: string; text: string }>(all, which)
    if (!chosen.length) throw new Error('No reminder or timer matches that.')
    const ids = new Set(chosen.map((c) => c.id))
    return new NeedsConfirmation(`Delete ${chosen.length} reminder or timer${chosen.length > 1 ? ' entries' : ''}: ${chosen.slice(0, 5).map((c) => c.text).join('; ')}`, async () => {
      data.reminders.update((items) => items.filter((i) => !ids.has(i.id)))
      return { deleted: chosen.length }
    })
  }
})
