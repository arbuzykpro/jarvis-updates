import { z } from 'zod'
import { FILE_KINDS } from '../../shared/types'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'find_files',
  description: 'Find the user\'s own files by name, kind and age, and show them. They then open one with a click.',
  input: z.object({ words: z.string().max(100).describe('Words from the name, or empty'), kind: z.enum(FILE_KINDS).optional(), days: z.number().int().min(1).max(3650).optional().describe('Not older than this') }),
  async run(query, { host }) {
    if (!host?.findFiles) throw new Error('Files cannot be searched here.')
    const all = await host.findFiles(query)
    return { found: all.length, newest: all.slice(0, 5).map((f) => ({ name: f.name, folder: f.folder, changed: new Date(f.at).toDateString() })), said: all.length ? `I found ${all.length === 1 ? all[0]!.name : `${all.length}${all.length === 40 ? ' or more' : ''} files. The best match is ${all[0]!.name}`}. It is on the screen.` : 'I found no file like that.' }
  }
})
