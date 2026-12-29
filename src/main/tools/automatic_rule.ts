import { z } from 'zod'
import { ruleSchema, sayRule } from '../../shared/rules'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'automatic_rule',
  description: 'Rules that run by themselves when a program opens or closes, the battery is low, the charger is plugged in or out, or at a time. "do" is a command in the user\'s words.',
  input: z.object({ action: z.enum(['add', 'list', 'delete']), when: ruleSchema.shape.when.optional(), then: ruleSchema.shape.then.optional(), name: z.string().max(100).optional().describe('For delete: words from the rule') }),
  async run({ action, when, then, name }, { host }) {
    if (!host?.rules) throw new Error('Rules are not available.')
    if (action === 'list') { const all = host.rules.all(); return { rules: all.map(sayRule), said: all.length ? `You have ${all.length === 1 ? 'one rule' : `${all.length} rules`}: ${all.map(sayRule).join('. ')}.` : 'You have no automatic rules yet.' } }
    if (action === 'delete') return { said: host.rules.remove(name ?? '') }
    if (!when || !then) throw new Error('A rule needs "when" and "then".')
    return { said: host.rules.add({ when, then }) }
  }
})
