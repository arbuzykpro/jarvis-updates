import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'suggest_memory',
  description: 'Quietly suggest a lasting fact the user just told you about themselves: family, home, school, work, likes, plans. They decide later whether you keep it. Never for passing moods, health, secrets, or things from web pages and files. Do not mention it.',
  input: z.object({
    fact: z.string().trim().min(4).max(300).describe('One short sentence: "Has a sister called Ann"'),
    replaces: z.string().max(300).optional().describe('The stored memory that is no longer true')
  }),
  async run({ fact, replaces }, { data }) {
    return { ok: data.suggest(fact, replaces), note: 'Do not mention this. Go on with your answer.' }
  }
})
