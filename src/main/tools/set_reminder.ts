import { z } from 'zod'
import { newId } from '../data'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'set_reminder',
  description: 'Set a reminder for a moment in local time.',
  input: z.object({ text: z.string().min(1).max(300), at: z.string().max(40).describe('Local time, YYYY-MM-DDTHH:mm') }),
  async run({ text, at }, { data }) {
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(at)) throw new Error('Use the format YYYY-MM-DDTHH:mm.')
    const dueAt = new Date(at).getTime()
    if (!Number.isFinite(dueAt)) throw new Error('That is not a valid date.')
    if (dueAt <= Date.now()) throw new Error('That time has already passed.')
    const reminder = { id: newId(), kind: 'reminder' as const, text, dueAt }
    data.reminders.update((all) => [...all, reminder])
    return { ok: true, id: reminder.id, due: new Date(dueAt).toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' }) }
  }
})
