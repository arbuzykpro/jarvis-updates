import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'ask_document',
  description: 'Ask about the document (PDF, scan or text) the user has opened in JARVIS.',
  input: z.object({ question: z.string().min(1).max(1000) }),
  limit: 6000,
  async run({ question }, { host, signal }) {
    if (!host?.document) throw new Error('No document is open.')
    return host.document(question, signal)
  }
})
