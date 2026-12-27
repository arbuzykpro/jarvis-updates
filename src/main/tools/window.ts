import { z } from 'zod'
import { act, findWindow, listWindows } from '../desktop'
import { defineTool } from '../toolbox'

const DONE = { focus: 'in front', minimize: 'minimised', maximize: 'maximised', restore: 'restored' }

export default defineTool({
  name: 'window',
  description: 'List the open windows, or bring one to the front, minimise, maximise or restore it. For all windows at once, use minimize.',
  input: z.object({ action: z.enum(['list', 'focus', 'minimize', 'maximize', 'restore']), window: z.string().min(1).max(200).optional().describe('Application name or part of the title. Not needed for list') }),
  async run({ action, window }) {
    if (action === 'list') return (await listWindows()).slice(0, 40).map((w) => ({ app: w.app || w.process, title: w.title.slice(0, 120), minimized: w.minimized }))
    if (!window) throw new Error('Say which window.')
    const w = await findWindow(window)
    await act(w, action)
    return { said: `${w.app || w.title} is ${DONE[action]}.` }
  }
})
