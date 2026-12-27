import { z } from 'zod'
import { act, assertAllowed, findWindow, riskyControl } from '../desktop'
import { defineTool, NeedsConfirmation } from '../toolbox'

export default defineTool({
  name: 'click',
  description: 'Click a button, link, tab, menu, checkbox or list entry by its name inside any open program, for example Launch in Prism Launcher. It only says that the click was made: use read_window to see what came of it.',
  input: z.object({ window: z.string().min(1).max(200).optional().describe('Program or title. Without it, the window in front'), control: z.string().trim().min(1).max(200).describe('The name shown on it'), which: z.number().int().min(1).max(50).optional().describe('Its number, when several have the same name'), double: z.boolean().optional().describe('Double-click, to open an entry of a list. A single click only selects it') }),
  async run({ window, control, which, double }) {
    const w = await findWindow(window)
    assertAllowed(w, 'click')
    const click = async () => { const { name } = await act(w, 'click', { control, which, double }); return { said: `I ${double ? 'double-clicked' : 'clicked'} ${name} in ${w.app || w.title}.` } }
    return riskyControl(control) ? new NeedsConfirmation(`Click "${control}" in ${w.app || w.title}`, click) : click()
  }
})
