import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'iphone',
  description: 'The user\'s iPhone. show: its live screen here. text: to its clipboard. link: open a page there. ask: a command for the JARVIS on it.',
  input: z.object({ action: z.enum(['show', 'hide', 'text', 'link', 'ask']), text: z.string().max(5000).optional() }),
  async run({ action, text }, { host }) {
    if (!host?.iphone) throw new Error('The iPhone is not available.')
    return { said: host.iphone(action, text ?? '') }
  }
})
