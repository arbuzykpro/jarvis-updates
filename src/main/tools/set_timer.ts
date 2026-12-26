import { z } from 'zod'
import { newId } from '../data'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'set_timer',
  description: 'Start a countdown timer.',
  input: z.object({ seconds: z.number().int().min(1).max(604800), label: z.string().max(120).optional() }),
  async run({ seconds, label }, { data }) {
    const timer = { id: newId(), kind: 'timer' as const, text: label ?? 'timer', dueAt: Date.now() + seconds * 1000 }
    data.reminders.update((all) => [...all, timer])
    return { ok: true, id: timer.id, ends: new Date(timer.dueAt).toLocaleTimeString('en-GB') }
  }
})
