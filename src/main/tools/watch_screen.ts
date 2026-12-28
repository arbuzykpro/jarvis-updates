import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'watch_screen',
  description: 'Watch the screen live, or stop. With tell_me_when you speak up when it happens there. For questions use see_screen.',
  input: z.object({ action: z.enum(['start', 'stop']), tell_me_when: z.string().min(2).max(300).optional().describe('Such as "the download is finished"') }),
  async run({ action, tell_me_when }, { host }) {
    if (!host?.watch) throw new Error('The screen is not available.')
    return { said: host.watch(action === 'start', tell_me_when) }
  }
})
