import { z } from 'zod'
import { act, assertAllowed, findWindow } from '../desktop'
import { defineTool, NeedsConfirmation } from '../toolbox'

export default defineTool({
  name: 'click',
  description: 'Click a button, link, tab, menu, checkbox or list entry by its name inside any open program, for example Launch in Prism Launcher. It only says that the click was made: use read_window to see what came of it.',
  input: z.object({ window: z.string().min(1).max(200).optional().describe('Program or title. Without it, the window in front'), control: z.string().trim().min(1).max(200).describe('The name shown on it'), which: z.number().int().min(1).max(50).optional().describe('Its number, when several have the same name'), double: z.boolean().optional().describe('Double-click, to open an entry of a list. A single click only selects it') }),
  async run({ window, control, which, double }) {
    const w = await findWindow(window)
    assertAllowed(w, 'click')
    const program = w.app || w.title
    const said = (name = control) => ({ said: `I ${double ? 'double-clicked' : 'clicked'} ${name} in ${program}.` })
    const { state, name } = await act(w, 'click', { control, which, double })
    if (state !== 'ask') return said(name)
    // Nothing was clicked yet. The user hears the name that is really on it, and only that one is clicked.
    return new NeedsConfirmation(`${double ? 'Double-click' : 'Click'} "${name}" in ${program}`, async () => said((await act(w, 'click', { control, which, double, approved: name })).name))
  }
})
