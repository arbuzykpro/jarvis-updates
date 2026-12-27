import { z } from 'zod'
import { calculate } from '../calc'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'calculate',
  description: 'Work out a sum exactly. Knows + - * / ^ % sqrt as √, and brackets.',
  input: z.object({ sum: z.string().min(1).max(200) }),
  async run({ sum }) {
    const result = calculate(sum)
    if (result === null) throw new Error('That is not a sum I can work out.')
    return { result }
  }
})
