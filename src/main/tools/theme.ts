import { z } from 'zod'
import { findTheme, HEX, THEMES } from '../../shared/theme'
import { defineTool } from '../toolbox'

const colour = z.string().regex(HEX).optional()
export default defineTool({
  name: 'theme',
  description: 'Your colours. "use" switches to a theme by name. "make" creates one from any idea: choose four vivid colours that capture it yourself, on a nearly black background.',
  input: z.object({
    action: z.enum(['use', 'make']), name: z.string().trim().min(1).max(30),
    main: colour.describe('#rrggbb'), second: colour, highlight: colour.describe('Unlike main'), background: colour
  }),
  async run({ action, name, main, second, highlight, background }, { host }) {
    if (!host?.themes) throw new Error('Themes are not available.')
    if (action === 'use') {
      const found = findTheme(name, host.themes.own())
      if (!found) return { error: `There is no theme called ${name}`, available: [...host.themes.own().map((t) => t.name), ...Object.values(THEMES)] }
      host.themes.use(found.id)
      return { now: found.name }
    }
    if (!main || !second || !highlight || !background) throw new Error('Give main, second, highlight and background.')
    host.themes.make({ name, a: main, b: second, h: highlight, bg: background })
    return { made: name, in_use: true, next: 'The user sees it now. They can change or delete it in Settings, under General.' }
  }
})
