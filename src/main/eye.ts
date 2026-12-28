import { AppError } from './errors'
import type { View, Watching } from '../shared/watch'

/** Films the screen. The pictures exist only in memory. */
export interface Camera {
  start(view: View, frame: (jpeg: Buffer) => void): void
  /** Changes how the running film is made. */
  view(view: View): void
  stop(): void
}
export interface Frame { seq: number; at: number; jpeg: Buffer }

/** He goes on watching this long after the last question about the screen. */
export const WATCH_MS = 5 * 60_000
/** The phone asks for the next picture at once, so a pause means that nobody looks any more. */
export const PHONE_MS = 8000
const HELD_MS = 15_000
const CALM: View = { fps: 1, width: 960, quality: 0.6 }
const SHARP: View = { fps: 8, width: 1600, quality: 0.65 }
/** For a phone that is away from home and may pay for its data. */
const LIGHT: View = { fps: 3, width: 960, quality: 0.5 }

/** Watches the screen live, for JARVIS himself and for the paired iPhone. */
export class Eye {
  private now: Frame | null = null
  private held: Frame[] = []
  private seq = 0
  private view: View | null = null
  private phone: { view: View } | null = null
  private jarvis = false
  private until: string | null = null
  private rest: NodeJS.Timeout | undefined
  private gone: NodeJS.Timeout | undefined
  private waiting = new Set<() => void>()

  constructor(private readonly camera: Camera, private readonly changed: (state: Watching) => void, private readonly picture: (frame: Frame) => void = () => {}) {}

  get state(): Watching { return { jarvis: this.jarvis, phone: this.phone !== null, until: this.until } }
  get latest(): Frame | null { return this.now }

  /** Starts watching, or goes on for a while. Returns false when he was watching already. */
  watch(until?: string | null): boolean {
    const first = !this.jarvis
    this.jarvis = true
    if (until !== undefined) this.until = until
    clearTimeout(this.rest)
    this.rest = setTimeout(() => this.rested(), WATCH_MS)
    this.film(first || until !== undefined)
    return first
  }
  /** Nothing was asked for a while. */
  private rested(): void { if (this.until) { this.watch(); return } this.unwatch() }
  unwatch(): boolean {
    if (!this.jarvis) return false
    clearTimeout(this.rest)
    this.jarvis = false
    this.until = null
    this.held = []
    this.film(true)
    return true
  }
  /** What was on the screen a few seconds before now, oldest first, so that he also sees what has changed. */
  earlier(now = Date.now()): Buffer[] {
    const old = this.held.filter((f) => now - f.at <= HELD_MS && f.seq !== this.now?.seq)
    const pick = [old.find((f) => now - f.at >= 8000), old.findLast((f) => now - f.at >= 2500)].filter((f) => f !== undefined)
    return [...new Set(pick)].map((f) => f.jpeg)
  }

  /** The phone opens the live screen. Only this lets it look, so it cannot come back after it was stopped here. */
  show(light: boolean): void {
    const first = !this.phone
    this.phone = { view: light ? LIGHT : SHARP }
    this.awake()
    this.film(first)
  }
  hide(): void {
    clearTimeout(this.gone)
    if (!this.phone) return
    this.phone = null
    this.film(true)
    this.wake()
  }
  private awake(): void { clearTimeout(this.gone); this.gone = setTimeout(() => this.hide(), PHONE_MS) }
  /** The next picture for the phone, as soon as there is one. Null when nothing has changed for a while. */
  async next(after: number, patience = 2500): Promise<Frame | null> {
    if (!this.phone) throw new Error('The live screen was stopped on the computer.')
    this.awake()
    if (!this.now || this.now.seq <= after) await new Promise<void>((done) => {
      const end = () => { clearTimeout(late); this.waiting.delete(end); done() }
      const late = setTimeout(end, patience)
      this.waiting.add(end)
    })
    if (!this.phone) throw new Error('The live screen was stopped on the computer.')
    this.awake()
    return this.now && this.now.seq > after ? this.now : null
  }
  stop(): void { this.unwatch(); this.hide() }

  private wake(): void { for (const end of [...this.waiting]) end() }
  private film(tell: boolean): void {
    const view = this.phone?.view ?? (this.jarvis ? CALM : null)
    if (view !== this.view) {
      const running = this.view !== null
      this.view = view
      if (!view) { this.camera.stop(); this.now = null; this.held = [] } else if (running) this.camera.view(view)
      else this.camera.start(view, (jpeg) => this.take(jpeg))
    }
    if (tell) this.changed(this.state)
  }
  private take(jpeg: Buffer, at = Date.now()): void {
    // The same picture again is not worth sending.
    if (!this.view || this.now?.jpeg.equals(jpeg)) return
    const frame = this.now = { seq: ++this.seq, at, jpeg }
    if (this.jarvis && at - (this.held.at(-1)?.at ?? 0) >= 900) this.held = [...this.held.filter((f) => at - f.at <= HELD_MS), frame]
    this.wake()
    this.picture(frame)
  }
}

export const LOOKOUT_MS = 20_000
const LOOKOUT_MAX = 60 * 60_000
export const lookoutQuestion = (what: string): string => `The user wants to be told when this happens on the screen: "${what}". Can you see on the screen now that it has happened? Start your answer with the single word YES or NO. After YES, tell the user in one short sentence what you see. When you are not sure, the answer is NO.`

/** Looks at the screen again and again until something has happened, and only while something on it changes. */
export class Lookout {
  private timer: NodeJS.Timeout | undefined
  private stopper: AbortController | null = null
  constructor(private readonly o: {
    /** Grows whenever the screen has changed. */
    seq: () => number
    ask: (question: string, signal: AbortSignal) => Promise<string>
    /** `line` is what to tell the user. */
    done: (line: string) => void
  }) {}

  start(what: string, now = Date.now()): void {
    this.stop()
    const stopper = this.stopper = new AbortController()
    const end = now + LOOKOUT_MAX
    let seen = -1
    let failed = 0
    const finish = (line: string) => { if (this.stopper === stopper) { this.stop(); this.o.done(line) } }
    const look = async (): Promise<void> => {
      if (Date.now() > end) { finish(`I watched the screen for an hour, but I did not see this: ${what}.`); return }
      const seq = this.o.seq()
      if (seq !== seen) {
        try {
          const answer = await this.o.ask(lookoutQuestion(what), AbortSignal.any([stopper.signal, AbortSignal.timeout(60_000)]))
          seen = seq
          failed = 0
          const yes = /^\W*yes\b[\s.,:;!–—-]*/i.exec(answer)
          if (yes) { finish(answer.slice(yes[0].length).replaceAll('*', '').trim() || `It has happened: ${what}.`); return }
        } catch (error) {
          if (stopper.signal.aborted) return
          const lasting = error instanceof AppError && ['missing-key', 'auth'].includes(error.kind)
          if (lasting || ++failed >= 3) { finish(`I had to stop watching for this: ${what}. My AI did not answer.`); return }
        }
      }
      if (this.stopper === stopper) this.timer = setTimeout(() => void look(), LOOKOUT_MS)
    }
    // The first look comes soon, but not before the film has started.
    this.timer = setTimeout(() => void look(), 3000)
  }
  stop(): void { clearTimeout(this.timer); this.stopper?.abort(); this.stopper = null }
}
