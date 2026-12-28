import { z } from 'zod'
import { programs, sizeText } from '../programs'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'top_programs',
  description: 'Programs using the most memory now. Use it when the computer is slow, then offer close_app.',
  input: z.object({}),
  async run() {
    const top = await programs()
    return { programs: top.map((p) => ({ name: p.name, memory: sizeText(p.mb) })), said: top.length ? `${top.slice(0, 3).map((p) => `${p.name} uses ${sizeText(p.mb)}`).join(', ')}. Say "close" and a name, and I will close it.` : 'I cannot see that on this computer.' }
  }
})
