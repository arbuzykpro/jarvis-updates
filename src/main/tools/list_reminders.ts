import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'list_reminders',
  description: 'List running timers and upcoming reminders.',
  input: z.object({}),
  async run(_input, { data }) {
    const now = Date.now()
    return data.reminders.get().toSorted((a, b) => a.dueAt - b.dueAt)
      .map((r) => ({ id: r.id, kind: r.kind, text: r.text, due: new Date(r.dueAt).toLocaleString('en-GB'), seconds_left: Math.round((r.dueAt - now) / 1000) }))
  }
})
