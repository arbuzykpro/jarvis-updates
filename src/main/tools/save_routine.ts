import { z } from 'zod'
import { usablePhrase } from '../../shared/routine'
import { newId } from '../data'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'save_routine',
  description: 'Save a voice shortcut: steps that run when the user says a phrase. Only when they ask. Replaces one of the same name.',
  input: z.object({
    name: z.string().trim().min(1).max(80),
    say: z.array(z.string().trim().min(2).max(60)).min(1).max(5).describe('Phrases that start it'),
    steps: z.array(z.string().trim().min(1).max(500)).min(1).max(20).describe('Commands in plain words, one each: "Set the volume to 10"')
  }),
  async run({ name, say, steps }, { data }) {
    if (!say.every(usablePhrase)) throw new Error('That phrase is too short or already has a meaning. Choose another one.')
    const same = data.workflows.get().find((w) => w.name.toLowerCase() === name.toLowerCase())
    const routine = { ...same, id: same?.id ?? newId(), name, say, steps }
    data.workflows.update((all) => same ? all.map((w) => (w.id === same.id ? routine : w)) : [...all, routine])
    return { ok: true, name, say, steps, replaced: !!same }
  }
})
