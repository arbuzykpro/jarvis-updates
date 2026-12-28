import { z } from 'zod'
import { claudeRequest } from '../../shared/about'
import { defineTool } from '../toolbox'
import { openApp } from './open_app'

export default defineTool({
  name: 'ask_claude',
  description: 'To get yourself changed or fixed: copies a request for Claude and opens the Claude app. The user sends it.',
  input: z.object({ request: z.string().min(3).max(4000).describe('With every detail given') }),
  async run({ request }, { host }) {
    if (!host) throw new Error('The clipboard is not available.')
    host.copy(claudeRequest(request, host.repository?.() ?? ''))
    const opened = await openApp('Claude', true).then(() => true, () => false)
    return { copied: true, opened, not_sent_yet: opened ? 'The user has to paste it into a chat in the Code tab and send it.' : 'The Claude app could not be opened here. The user can paste it at claude.ai/code.' }
  }
})
