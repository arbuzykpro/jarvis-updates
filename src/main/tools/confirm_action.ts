import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'confirm_action',
  description: 'Carry out (or drop) the action that is waiting for confirmation, after the user has answered.',
  input: z.object({ approved: z.boolean() }),
  async run({ approved }, { pending }) {
    if (!approved) return { dropped: pending.drop() }
    const action = pending.take()
    if (!action) throw new Error('Nothing is waiting for confirmation, or the user has not answered yet.')
    return { done: action.summary, result: await action.execute() }
  }
})
