import { z } from 'zod'

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const ruleSchema = z.object({
  id: z.string().max(60).optional(),
  /** What has to happen. */
  when: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('open'), app: z.string().trim().min(2).max(80) }),
    z.object({ kind: z.literal('close'), app: z.string().trim().min(2).max(80) }),
    z.object({ kind: z.literal('battery'), below: z.number().int().min(5).max(95) }),
    z.object({ kind: z.literal('power'), plugged: z.boolean() }),
    z.object({ kind: z.literal('time'), at: time, weekdays: z.boolean() })
  ]),
  /** What follows. `do` is a command as the user would say it. */
  then: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('do'), text: z.string().trim().min(2).max(300) }),
    z.object({ kind: z.literal('say'), text: z.string().trim().min(2).max(300) }),
    z.object({ kind: z.literal('phone'), text: z.string().trim().min(2).max(300) })
  ]),
  off: z.boolean().optional()
})
export type RuleInput = z.infer<typeof ruleSchema>
export type Rule = RuleInput & { id: string }
export const MAX_RULES = 30

const small = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
export function sayWhen(w: Rule['when']): string {
  switch (w.kind) {
    case 'open': return `When you open ${w.app}`
    case 'close': return `When you close ${w.app}`
    case 'battery': return `When the battery falls below ${w.below}%`
    case 'power': return w.plugged ? 'When you plug in the charger' : 'When you unplug the charger'
    case 'time': return w.weekdays ? `Every weekday at ${w.at}` : `Every day at ${w.at}`
  }
}
export const sayThen = (t: Rule['then']): string => t.kind === 'do' ? small(t.text) : t.kind === 'say' ? `say “${t.text}”` : `send “${t.text}” to your iPhone`
export const sayRule = (r: Pick<Rule, 'when' | 'then'>): string => `${sayWhen(r.when)}, ${sayThen(r.then)}`

/** "Every weekday at 21:00, pause the music". */
function readTime(text: string): RuleInput | null {
  const m = /^(?:every ?day|daily|(every weekday|on weekdays|weekdays)) at (\d{1,2})(?::(\d{2}))? ?(am|pm)?,? (?:then |please )?(.{3,250})$/i.exec(text)
  if (!m) return null
  const h = m[4] ? (Number(m[2]) % 12) + (/pm/i.test(m[4]) ? 12 : 0) : Number(m[2]), min = m[3] ?? '00'
  return h > 23 || Number(min) > 59 || (!m[3] && !m[4]) ? null : { when: { kind: 'time', at: `${String(h).padStart(2, '0')}:${min}`, weekdays: !!m[1] }, then: readThen(m[5]!) }
}
function readWhen(text: string): Rule['when'] | null {
  const t = text.trim()
  let m = /^(?:my |the )?(?:laptop(?:'s)? |computer(?:'s)? |pc(?:'s)? )?battery (?:is|gets|falls|drops|goes)(?: to)? (?:below|under|less than|lower than) (\d{1,2}) ?(?:%|percent)$/i.exec(t)
  if (m) return Number(m[1]) >= 5 && Number(m[1]) <= 95 ? { kind: 'battery', below: Number(m[1]) } : null
  if (/^i (?:plug in|connect)(?: (?:the|my) (?:charger|power|laptop|computer|pc))?$|^(?:the |my )?(?:laptop|computer|pc|charger) is plugged in$/i.test(t)) return { kind: 'power', plugged: true }
  if (/^i (?:unplug|disconnect)(?: (?:the|my) (?:charger|power|laptop|computer|pc))?$|^(?:the |my )?(?:laptop|computer|pc|charger) is unplugged$/i.test(t)) return { kind: 'power', plugged: false }
  m = /^i (?:open|start|launch|play|run) (?:the )?(.{2,60}?)(?: app)?$/i.exec(t) ?? /^(.{2,60}?) (?:opens|starts|launches|is opened|is running)$/i.exec(t)
  if (m) return bad(m[1]!) ? null : { kind: 'open', app: m[1]! }
  m = /^i (?:close|quit|exit|stop|stop playing) (?:the )?(.{2,60}?)(?: app)?$/i.exec(t) ?? /^(.{2,60}?) (?:closes|is closed|ends)$/i.exec(t)
  return m && !bad(m[1]!) ? { kind: 'close', app: m[1]! } : null
}
const bad = (app: string) => /^(?:it|this|that|something|anything|jarvis|you|my .*|a .*|an .*)$/i.test(app.trim())
function readThen(text: string): Rule['then'] {
  const t = text.trim()
  const phone = /^(?:tell|notify|warn|alert|remind) me on my i?phone(?: that| to)?\b:? ?(.*)$/i.exec(t) ?? /^send (?:me )?(?:an? )?(?:message|alert|notification)?\s*(?:saying )?(.{0,200}?) ?to my i?phone$/i.exec(t)
  if (phone) return { kind: 'phone', text: phone[1]?.trim() || 'Something you asked me to watch has happened.' }
  const say = /^(?:say|tell me|remind me)(?: that| to)?:? ["“']?(.{2,250}?)["”']?$/i.exec(t)
  return say ? { kind: 'say', text: say[1]!.charAt(0).toUpperCase() + say[1]!.slice(1) } : { kind: 'do', text: t }
}
/** Understands "When I open Minecraft, turn on quiet mode". Null when it is something else, such as "when I say". */
export function readRule(text: string): RuleInput | null {
  const daily = readTime(text.trim().replace(/[.!]+$/, ''))
  if (daily) return daily
  const m = /^(?:every time|always when|whenever|when|if|as soon as) (.{3,120}?),? (?:then |please )?((?:turn|switch|start|stop|open|close|launch|set|mute|unmute|pause|play|show|say|tell|notify|warn|alert|remind|send|minimi[sz]e|run|read|lock|begin|end|quiet|focus|give|use)\b.{1,250})$/i.exec(text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().replace(/[.!]+$/, ''))
  const comma = m && /^(.{3,120}), (.+)$/.exec(text.replace(/^(?:every time|always when|whenever|when|if|as soon as) /i, '').replace(/[.!]+$/, ''))
  const [first, second] = comma ? [comma[1]!, comma[2]!.replace(/^(?:then|please) /i, '')] : [m?.[1], m?.[2]]
  if (!first || !second || /^i say\b/i.test(first)) return null
  const when = readWhen(first)
  return when && { when, then: readThen(second) }
}
const plain = (s: string) => s.toLowerCase().replace(/\.exe$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Whether a running program is the one that is meant. Minecraft runs as Java, so window titles count too. */
export const sameApp = (said: string, names: string[]): boolean => { const q = plain(said); return !!q && names.some((n) => ` ${plain(n)} `.includes(` ${q} `) || plain(n).replaceAll(' ', '') === q.replaceAll(' ', '')) }
