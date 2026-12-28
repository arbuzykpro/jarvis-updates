import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'see_screen',
  description: 'See the user\'s screen right now and answer a question about it, also when they talk about something in front of them ("what is this").',
  input: z.object({ question: z.string().min(1).max(1000) }),
  limit: 6000,
  async run({ question }, { host, signal }) {
    if (!host) throw new Error('The screen is not available.')
    return { seen: await host.see(question, signal) }
  }
})
