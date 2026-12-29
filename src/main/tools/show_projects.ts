import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'show_projects',
  description: 'Show the gallery of everything the agents have built.',
  input: z.object({}),
  async run(_input, { host }) {
    if (!host?.projects) throw new Error('The gallery is not available.')
    const n = host.projects()
    return { projects: n, said: n ? `Here ${n === 1 ? 'is the one project' : `are the ${n} projects`} the agents have built.` : 'The agents have not built anything yet.' }
  }
})
