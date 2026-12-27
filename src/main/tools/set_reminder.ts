import { z } from 'zod'
import { REPEATS } from '../../shared/repeat'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'set_reminder',
  description: 'Set a reminder for a moment in local time, once or repeating.',
  input: z.object({ text: z.string().min(1).max(300), at: z.string().max(40).describe('First time, local, YYYY-MM-DDTHH:mm'), repeat: z.enum(REPEATS).optional() }),
  async run({ text, at, repeat }, { data }) {
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(at)) throw new Error('Use the format YYYY-MM-DDTHH:mm.')
    const dueAt = new Date(at).getTime()
    if (!Number.isFinite(dueAt)) throw new Error('That is not a valid date.')
    if (dueAt <= Date.now()) throw new Error('That time has already passed.')
    const reminder = data.addReminder(text, dueAt, repeat)
    return { ok: true, id: reminder.id, due: new Date(dueAt).toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' }), ...(repeat ? { repeats: repeat } : {}) }
  }
})
