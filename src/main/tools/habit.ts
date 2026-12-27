import { z } from 'zod'
import { doneOn, habitLine, logged, streak } from '../../shared/habits'
import { findByText, newId } from '../data'
import { defineTool, NeedsConfirmation } from '../toolbox'

export default defineTool({
  name: 'habit',
  description: 'The user\'s habits: log one as done, take that back, start or stop tracking one, or list them with their streaks.',
  input: z.object({ action: z.enum(['done', 'undo', 'new', 'delete', 'list']), name: z.string().trim().min(2).max(80).optional(), yesterday: z.boolean().optional() }),
  async run({ action, name, yesterday }, { data }) {
    const now = Date.now()
    const all = data.habits.get()
    if (action === 'list') return { habits: all.map((h) => ({ name: h.text, today: doneOn(h, now), streak_days: streak(h, now) })) }
    if (!name) throw new Error('Which habit?')
    if (action === 'new') {
      if (all.some((h) => h.text.toLowerCase() === name.toLowerCase())) throw new Error('That habit is tracked already.')
      if (all.length >= 30) throw new Error('There are 30 habits already. One has to be deleted first.')
      data.habits.update((list) => [...list, { id: newId(), text: name[0]!.toUpperCase() + name.slice(1), createdAt: now, log: {} }])
      return { tracking: name }
    }
    const found = findByText(all, name)
    if (!found.length) throw new Error(`No habit is called "${name}".`)
    if (found.length > 1) return { ambiguous: found.map((h) => h.text) }
    const habit = found[0]!
    if (action === 'delete') return new NeedsConfirmation(`Stop tracking ${habit.text} and delete its history`, async () => { data.habits.update((list) => list.filter((h) => h.id !== habit.id)) })
    const back = yesterday ? 1 : 0
    const next = logged(habit, action === 'done' ? 1 : -1, now, back)
    data.habits.update((list) => list.map((h) => (h.id === habit.id ? next : h)))
    return { said: action === 'done' ? habitLine(next, now, back) : `Taken back: ${habit.text}.` }
  }
})
