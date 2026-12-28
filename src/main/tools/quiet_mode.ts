import { z } from 'zod'
import { MAX_QUIET } from '../../shared/quiet'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'quiet_mode',
  description: 'Total silence for a lesson, meeting or sleep: no voice, sounds or pop-ups until the minutes are over. Without minutes the user is asked.',
  input: z.object({ action: z.enum(['start', 'stop']), minutes: z.number().int().min(1).max(MAX_QUIET).optional() }),
  async run({ action, minutes }, { host }) {
    if (!host?.quiet) throw new Error('Quiet mode is not available.')
    return { ok: true, state: host.quiet(action === 'stop' ? null : (minutes ?? 0)) }
  }
})
