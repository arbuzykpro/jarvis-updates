import models from '../../config/models.json'
import { AI_NAMES, SERVICE_NAMES, type AiName, type LimitRow, type ServiceName } from '../shared/types'
import { dayKey } from '../shared/usage'

/** What is kept between starts: only counts, never what was asked. */
export interface LimitLog { day: string; used: Record<string, { tokens: number; requests: number }> }
interface Meter { service: ServiceName; left?: number; most?: number; minuteLeft?: number; minuteMost?: number; back: number; at: number }

/** "2m59.56s", "1h3m" or "7.66s" in seconds. */
export function waitSeconds(text: string | null): number {
  if (!text) return 0
  if (/^[\d.]+$/.test(text)) return Number(text)
  let sum = 0
  for (const [, n, unit] of text.matchAll(/([\d.]+)(ms|d|h|m|s)/g)) sum += Number(n) * { ms: 0.001, s: 1, m: 60, h: 3600, d: 86_400 }[unit as 's']
  return sum
}
const count = (value: string | null): number | undefined => value !== null && /^\d+$/.test(value) ? Number(value) : undefined

/** How much of its allowance each model has left. The services say so with every answer. */
export class Limits {
  private readonly meters = new Map<string, Meter>()
  /** Models that have reached their limit, and until when. */
  readonly tired = new Map<string, number>()
  private log: LimitLog = { day: '', used: {} }
  private save: (log: LimitLog) => void = () => {}
  revision = 0

  keep(log: LimitLog, save: (log: LimitLog) => void): void { this.log = log; this.save = save }
  private today(): LimitLog { const day = dayKey(Date.now()); if (this.log.day !== day) this.log = { day, used: {} }; return this.log }

  note(service: ServiceName, model: string, headers: Headers): void {
    const h = (name: string) => headers.get(`x-ratelimit-${name}`)
    const meter: Meter = { service, left: count(h('remaining-requests')), most: count(h('limit-requests')), minuteLeft: count(h('remaining-tokens')), minuteMost: count(h('limit-tokens')), back: Date.now() + waitSeconds(h('reset-requests')) * 1000, at: Date.now() }
    if (meter.left === undefined && meter.minuteLeft === undefined) return
    this.meters.set(model, meter)
    // The last request would only be refused, so another model takes over just before.
    if (meter.left === 0 && meter.back > Date.now()) this.rest(model, meter.back)
    this.revision++
  }
  used(service: ServiceName, model: string, tokens: number): void {
    const log = this.today(), old = log.used[model] ?? { tokens: 0, requests: 0 }
    if (!this.meters.has(model)) this.meters.set(model, { service, back: 0, at: Date.now() })
    log.used[model] = { tokens: old.tokens + (Number.isFinite(tokens) ? Math.max(0, Math.round(tokens)) : 0), requests: old.requests + 1 }
    this.save({ ...log })
    this.revision++
  }
  rest(model: string, until: number): void { this.tired.set(model, until); this.revision++ }
  until(model: string): number { return this.tired.get(model) ?? 0 }
  forget(): void { this.tired.clear(); this.meters.clear() }

  rows(): LimitRow[] {
    const log = this.today(), now = Date.now()
    const names = new Map([...[...this.meters].map(([m, x]) => [m, x.service] as const), ...AI_NAMES.flatMap((ai) => chatModels(ai).filter((m) => log.used[m]).map((m) => [m, SERVICE_NAMES[ai]] as const))])
    return [...names].map(([model, service]) => {
      const m = this.meters.get(model), u = log.used[model]
      // A minute later the allowance for the minute is full again, and so is that of the day after its time.
      const fresh = m && now - m.at < 60_000
      return { service, model: model.replace(/^.*\//, ''), left: m && m.back > now ? m.left ?? null : m?.most ?? null, most: m?.most ?? null, minute: m?.minuteMost ? Math.round(100 * (fresh ? m.minuteLeft ?? 0 : m.minuteMost) / m.minuteMost) : null, tokens: u?.tokens ?? 0, requests: u?.requests ?? 0, back: this.until(model) > now ? this.until(model) : 0 }
    })
  }
}
export const limits = new Limits()

/** The chat models of a service, the best first. */
export const chatModels = (ai: AiName, long = false): string[] => {
  const { model, others = [] } = models.chat[ai] as { model: string; others?: string[] }
  return [model, ...(ai === 'groq' && long ? [...others].reverse() : others)]
}
/** From when on a service can be asked again. */
export const readyAt = (ai: AiName): number => Math.min(...chatModels(ai).map((m) => limits.until(m)))

/** The services with a free plan come first. The others cost money for every answer. */
const FREE: AiName[] = ['nvidia', 'openrouter', 'gemini', 'groq'], ALL: AiName[] = [...FREE, 'openai', 'claude']
/** Whether another AI with a key may take over from the chosen one. */
export const mayHelp = (chosen: AiName, spare: 'off' | 'free' | 'all', has: (ai: AiName) => boolean): boolean => spare !== 'off' && (spare === 'free' ? FREE : ALL).some((ai) => ai !== chosen && has(ai))
/** The AI to ask now: the chosen one, or another with a key while that one has reached its limit. */
export function pickAi(chosen: AiName, spare: 'off' | 'free' | 'all', has: (ai: AiName) => boolean, now = Date.now()): AiName {
  if (spare === 'off' || readyAt(chosen) <= now + 8000) return chosen
  return (spare === 'free' ? FREE : ALL).find((ai) => ai !== chosen && has(ai) && readyAt(ai) <= now) ?? chosen
}
