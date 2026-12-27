import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'send_file',
  description: 'Send files to the user\'s iPhone. Opens a window where they pick them.',
  input: z.object({}),
  async run(_input, { host }) {
    if (!host?.sendFile) throw new Error('Sending files is not available.')
    return { said: host.sendFile() }
  }
})
