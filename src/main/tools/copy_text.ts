import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'copy_text',
  description: 'Put text on the clipboard when the user asks, ready to paste. Good for anything long or exact.',
  input: z.object({ text: z.string().min(1).max(20_000) }),
  async run({ text }, { host }) {
    if (!host) throw new Error('The clipboard is not available.')
    host.copy(text)
    return { copied: text.length }
  }
})
