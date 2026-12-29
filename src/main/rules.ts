import { sameApp, type Rule } from '../shared/rules'

interface Deps { rules: () => Rule[]; /** Names of the running programs and their windows. */ running: () => Promise<string[]>; battery: () => Promise<{ percent: number; plugged_in: boolean } | null>; act: (rule: Rule) => void }
/** Looks every few seconds whether something has happened that the user has made a rule for. */
export class Rules {
  private open: string[] | null = null
  private power: { percent: number; plugged_in: boolean } | null = null
  private last: number
  private busy = false
  constructor(private readonly deps: Deps, now = Date.now()) { this.last = now }

  async look(now = Date.now()): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      const rules = this.deps.rules().filter((r) => !r.off), before = this.last
      this.last = now
      const fire = (hit: (r: Rule) => boolean) => rules.filter(hit).forEach((r) => this.deps.act(r))
      // After a sleep of the computer, times that passed long ago are left out.
      fire(({ when: w }) => {
        if (w.kind !== 'time') return false
        const at = new Date(now); const [h, m] = w.at.split(':').map(Number) as [number, number]; at.setHours(h, m, 0, 0)
        return at.getTime() > before && at.getTime() <= now && now - at.getTime() < 300_000 && !(w.weekdays && [0, 6].includes(at.getDay()))
      })
      if (rules.some((r) => r.when.kind === 'open' || r.when.kind === 'close')) {
        const old = this.open, names = await this.deps.running()
        this.open = names
        // What already runs when JARVIS starts has not just been opened.
        if (old) fire(({ when: w }) => w.kind === 'open' ? sameApp(w.app, names) && !sameApp(w.app, old) : w.kind === 'close' && sameApp(w.app, old) && !sameApp(w.app, names))
      } else this.open = null
      if (rules.some((r) => r.when.kind === 'battery' || r.when.kind === 'power')) {
        const old = this.power, power = await this.deps.battery()
        this.power = power
        if (old && power) fire(({ when: w }) => w.kind === 'battery' ? power.percent < w.below && old.percent >= w.below && !power.plugged_in : w.kind === 'power' && power.plugged_in === w.plugged && old.plugged_in !== w.plugged)
      } else this.power = null
    } finally { this.busy = false }
  }
}
