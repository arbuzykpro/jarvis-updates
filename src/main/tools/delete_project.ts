import { z } from 'zod'
import { defineTool, NeedsConfirmation } from '../toolbox'

export default defineTool({
  name: 'delete_project',
  description: 'Move a project the agents built to the Recycle Bin. Needs confirmation.',
  input: z.object({ name: z.string().min(1).max(60) }),
  async run({ name }, { host }) {
    if (!host?.bin) throw new Error('Projects cannot be deleted here.')
    const project = host.bin.find(name)
    if (!project) throw new Error(`There is no project called ${name}`)
    return new NeedsConfirmation(`Move the project “${project}” to the Recycle Bin`, async () => {
      const why = await host.bin!.remove(project)
      if (why) throw new Error(why)
      return { said: `${project} is in the Recycle Bin.` }
    })
  }
})
