import { z } from 'zod'
import { act, assertAllowed, findWindow, parseKeys, riskyKeys } from '../desktop'
import { defineTool, NeedsConfirmation } from '../toolbox'

export default defineTool({
  name: 'press_keys',
  description: 'Press a key or shortcut in an open window, such as ctrl+s, f5 or pagedown. Enter, delete and alt+f4 need confirmation.',
  input: z.object({ window: z.string().min(1).max(200), keys: z.string().min(1).max(40) }),
  async run({ window, keys }) {
    const codes = parseKeys(keys)
    const w = await findWindow(window)
    assertAllowed(w, 'keys')
    const press = async () => { await act(w, 'keys', { keys: codes }); return { said: `I pressed ${keys} in ${w.app || w.title}.`, note: 'What it did is unknown. Use read_window to check.' } }
    return riskyKeys(codes) ? new NeedsConfirmation(`Press ${keys} in ${w.app || w.title}`, press) : press()
  }
})
