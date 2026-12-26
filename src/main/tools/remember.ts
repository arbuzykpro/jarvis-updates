import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'remember',
  description: 'Save a lasting fact or preference about the user. Only when they ask. Never passwords or keys.',
  input: z.object({ fact: z.string().min(2).max(300) }),
  async run({ fact }, { data }) {
    return { ok: true, id: data.addMemory(fact).id }
  }
})
