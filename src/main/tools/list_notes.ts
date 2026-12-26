import { z } from 'zod'
import { findByText } from '../data'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'list_notes',
  description: 'Read the saved notes, optionally only those that match a search.',
  input: z.object({ search: z.string().max(200).optional() }),
  async run({ search }, { data }) {
    const all = data.notes.get()
    return (search ? findByText(all, search) : all).slice(-40)
  }
})
