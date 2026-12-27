import { z } from 'zod'
import { act, assertAllowed, findWindow } from '../desktop'
import { defineTool, NeedsConfirmation } from '../toolbox'

export default defineTool({
  name: 'type_text',
  description: 'Type text into an open window, as if from the keyboard. Pressing Enter needs confirmation, because it can send things.',
  input: z.object({ window: z.string().min(1).max(200), text: z.string().min(1).max(3000), field: z.string().trim().min(1).max(200).optional().describe('Name of the text field. Without it, the text goes where the cursor is'), enter: z.boolean().optional().describe('Press Enter afterwards') }),
  async run({ window, text, field, enter }) {
    const w = await findWindow(window)
    assertAllowed(w, 'type')
    const program = w.app || w.title
    const type = async () => {
      const { seen } = await act(w, 'type', { control: field, text, enter })
      return { said: seen ? `The text is in ${program}.` : `I typed it into ${program}, but I can't check whether it arrived.` }
    }
    // A new line is the Enter key too.
    return enter || /[\r\n]/.test(text) ? new NeedsConfirmation(`Type "${text.length > 80 ? `${text.slice(0, 80)}…` : text}" into ${program} and press Enter`, type) : type()
  }
})
