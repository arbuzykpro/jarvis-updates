import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'snooze_reminder',
  description: 'Bring the reminder that just came due back later.',
  input: z.object({ minutes: z.number().int().min(1).max(1440).optional() }),
  async run({ minutes = 10 }, { data }) {
    if (!data.lastDue) throw new Error('No reminder has come due yet.')
    data.addReminder(data.lastDue, Date.now() + minutes * 60_000)
    return { ok: true, text: data.lastDue, minutes }
  }
})
