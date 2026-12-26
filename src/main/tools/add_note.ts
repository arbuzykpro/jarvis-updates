import { z } from 'zod'
import { newId } from '../data'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'add_note',
  description: 'Save a note.',
  input: z.object({ text: z.string().min(1).max(2000) }),
  async run({ text }, { data }) {
    const item = { id: newId(), text, createdAt: Date.now() }
    data.notes.update((all) => [...all, item])
    return { ok: true, id: item.id }
  }
})
