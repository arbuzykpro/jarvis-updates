import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'show_clipboard',
  description: 'Show the user on screen what they copied earlier. "search": words from it, or "link". You learn only how many match.',
  input: z.object({ search: z.string().max(100).optional() }),
  async run({ search = '' }, { host }) {
    if (!host?.clips) throw new Error('The clipboard history is not available.')
    const found = host.clips(search)
    if (found === null) return { said: 'I do not keep what you copy. You can switch that on in Settings, under General.' }
    return { found, said: found ? `Here ${found === 1 ? 'is one thing' : `are ${found} things`} you copied.` : 'I found nothing like that among the things you copied.' }
  }
})
