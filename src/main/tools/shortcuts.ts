import { z } from 'zod'
import { matchName } from '../os'
import { defineTool, NeedsConfirmation } from '../toolbox'

export default defineTool({
  name: 'shortcuts',
  description: 'List the voice shortcuts (routines), or delete one.',
  input: z.object({ action: z.enum(['list', 'delete']), name: z.string().max(80).optional() }),
  async run({ action, name = '' }, { data }) {
    const all = data.workflows.get()
    const mine = all.filter((w) => w.say?.length)
    if (action === 'list') return { said: mine.length ? `You have ${mine.length === 1 ? 'one shortcut' : `${mine.length} shortcuts`}: ${mine.map((w) => w.say![0]).join(', ')}.` : 'You have no shortcuts yet. Say, for example: when I say game time, open Prism Launcher and set the volume to 40.' }
    const found = matchName(all.flatMap((w) => [w.name, ...w.say ?? []].map((n) => ({ name: n, w }))), name)?.w
    if (!found) throw new Error(`I know no shortcut called "${name}"`)
    return new NeedsConfirmation(`Delete the shortcut ${found.name}`, async () => {
      data.workflows.update((list) => list.filter((w) => w.id !== found.id))
      return { said: `I have forgotten ${found.name}.` }
    })
  }
})
