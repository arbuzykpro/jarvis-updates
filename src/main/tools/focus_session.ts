import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'focus_session',
  description: 'Start or stop a focus session. Announcements wait until it ends.',
  input: z.object({ action: z.enum(['start', 'stop']), minutes: z.number().int().min(1).max(240).optional() }),
  async run({ action, minutes }, { host }) {
    if (!host) throw new Error('Focus sessions are not available.')
    return { ok: true, state: host.focus(action === 'stop' ? null : (minutes ?? 0)) }
  }
})
