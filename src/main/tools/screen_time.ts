import { z } from 'zod'
import { dayKey, findApp, ranked, sayUsage, setLimit, spoken, together, total } from '../../shared/usage'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'screen_time',
  description: 'Time spent at this computer and in each program, and daily limits.',
  input: z.object({
    action: z.enum(['report', 'limit', 'remove_limit']).default('report'),
    when: z.enum(['today', 'yesterday', 'week']).default('today'),
    app: z.string().trim().min(1).max(80).optional().describe('Empty for all'),
    minutes: z.number().int().min(1).max(1440).optional()
  }),
  async run({ action, when, app, minutes }, { host }) {
    const screen = host?.screenTime
    if (!screen) throw new Error('Screen time is counted on Windows only.')
    if (!screen.on()) throw new Error('Screen time is off. The user can switch it on in the Screen time tab')
    const log = screen.log()
    const named = app ? findApp(log, app) : '*'
    if (action === 'report') {
      const now = Date.now()
      const day = when === 'week' ? together(log, now, 7) : log[dayKey(now, when === 'yesterday' ? 1 : 0)]
      const words = when === 'week' ? 'in the last seven days' : when
      if (app) { const s = named ? day?.[named] ?? 0 : 0; return { said: s >= 60 ? `You used ${named} for ${spoken(s)} ${words}.` : `I have counted no time in ${named ?? app} ${words}.` } }
      return { said: sayUsage(day, words), total_minutes: Math.round(total(day) / 60), programs: ranked(day).slice(0, 10).map((a) => ({ name: a.app, minutes: Math.round(a.seconds / 60) })), limits: screen.limits() }
    }
    if (!named) throw new Error(`I have not seen a program called "${app}" in use yet. The name must be one from the Screen time tab`)
    if (action === 'limit' && !minutes) throw new Error('How many minutes a day?')
    screen.setLimits(setLimit(screen.limits(), named, action === 'limit' ? minutes! : null))
    const what = named === '*' ? 'the computer' : named
    return { said: action === 'limit' ? `I will tell you when you have used ${what} for ${spoken(minutes! * 60)} in a day.` : `There is no limit for ${what} any more.` }
  }
})
