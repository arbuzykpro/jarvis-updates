import { z } from 'zod'
import { readRule, sayRule } from '../../shared/rules'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'automatic_rule',
  description: 'Rules that run by themselves. Add takes one English sentence: "When I open/close <program>", "When the battery is under 20%", "When I plug in/unplug the charger" or "Every day/weekday at 21:00", then a comma and a command, "say ..." or "tell me on my iPhone ...". Delete takes words from the rule.',
  input: z.object({ action: z.enum(['add', 'list', 'delete']), rule: z.string().max(400).optional() }),
  async run({ action, rule = '' }, { host }) {
    if (!host?.rules) throw new Error('Rules are not available.')
    if (action === 'list') { const all = host.rules.all(); return { rules: all.map(sayRule), said: all.length ? `You have ${all.length === 1 ? 'one rule' : `${all.length} rules`}: ${all.map(sayRule).join('. ')}.` : 'You have no automatic rules yet.' } }
    if (action === 'delete') return { said: host.rules.remove(rule) }
    const made = readRule(rule)
    if (!made) throw new Error('That is not one of the possible rules')
    return { said: host.rules.add(made) }
  }
})
