import { randomUUID } from 'node:crypto'
import { z } from 'zod'

/** Something about this computer that the user should hear of on the phone too. */
export interface PcAlert { id: string; at: number; title: string; text: string }
export const alertsSchema = z.array(z.object({ id: z.string(), at: z.number(), title: z.string(), text: z.string() }))

export interface Health { cpu: number; ram: number; disk: number; freeGb: number; /** Null while plugged in or without a battery. */ battery: number | null }
const DAY = 86_400_000

interface Rule { name: string; bad(h: Health): boolean; /** Good again, with some distance, so a value on the edge does not ring over and over. */ fine(h: Health): boolean; /** Looks in a row, one a minute. */ looks: number; tell(h: Health): [string, string] }
const RULES: Rule[] = [
  { name: 'battery', bad: (h) => h.battery !== null && h.battery <= 20, fine: (h) => h.battery === null || h.battery > 30, looks: 1, tell: (h) => ['Your computer needs power', `The battery is at ${h.battery} percent, and it is not plugged in.`] },
  { name: 'empty', bad: (h) => h.battery !== null && h.battery <= 7, fine: (h) => h.battery === null || h.battery > 15, looks: 1, tell: (h) => ['Your computer is about to switch off', `Only ${h.battery} percent of the battery is left.`] },
  { name: 'disk', bad: (h) => h.disk >= 95, fine: (h) => h.disk < 92, looks: 2, tell: (h) => ['The disk is nearly full', `${h.freeGb} GB are left on your computer.`] },
  { name: 'ram', bad: (h) => h.ram >= 95, fine: (h) => h.ram < 85, looks: 5, tell: (h) => ['Your computer is short of memory', `${h.ram} percent has been in use for several minutes. Closing a program would help.`] },
  { name: 'cpu', bad: (h) => h.cpu >= 95, fine: (h) => h.cpu < 70, looks: 10, tell: () => ['Your computer is working very hard', 'The processor has been at its limit for ten minutes.'] }
]

/** A short list of news about this computer, which the phone collects when it connects. */
export class Alerts {
  private readonly counts = new Map<string, number>()
  private readonly told = new Set<string>()
  constructor(private readonly file: { get(): PcAlert[]; set(list: PcAlert[]): void }) {}

  add(title: string, text: string, now = Date.now()): void {
    this.file.set([...this.file.get().filter((a) => a.at > now - DAY), { id: randomUUID(), at: now, title, text }].slice(-30))
  }
  clear(): void { this.file.set([]) }
  /** What happened after this moment, at most a day ago. */
  since(at: number, now = Date.now()): PcAlert[] { return this.file.get().filter((a) => a.at > Math.max(at, now - DAY)) }

  look(health: Health, now = Date.now()): void {
    for (const rule of RULES) {
      if (rule.fine(health)) this.told.delete(rule.name)
      const count = rule.bad(health) ? (this.counts.get(rule.name) ?? 0) + 1 : 0
      this.counts.set(rule.name, count)
      if (count < rule.looks || this.told.has(rule.name)) continue
      this.told.add(rule.name)
      this.add(...rule.tell(health), now)
    }
  }
}
