import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'start_agent',
  description: 'Give an agent a longer job in the background. coding builds real files: games, websites, scripts, programs. While it works, more wishes go to it the same way. research searches the web. team researches, builds and checks one job.',
  input: z.object({ agent: z.enum(['coding', 'team', 'research', 'memory', 'browser', 'task', 'system']), task: z.string().min(2).max(4000).describe('Everything the user wants') }),
  async run({ agent, task }, { host }) {
    if (!host?.agent) throw new Error('The agents are not available.')
    return { said: host.agent(agent, task) }
  }
})
