import { z } from 'zod'
import type { AppAction } from '../shared/apps'
import type { DataStore } from './data'
import type { ToolSpec } from './chat'
import type { MapStory } from '../shared/types'
import type { LiveName } from '../shared/live'
import type { OwnTheme } from '../shared/theme'
import type { Limit, UsageLog } from '../shared/usage'
import type { Rule } from '../shared/rules'
import type { FileHit, FileQuery, Finding } from '../shared/types'

/** What a tool may use. Nothing here gives access to a shell. */
export interface ToolContext {
  data: DataStore
  signal: AbortSignal
  openExternal: (url: string) => Promise<void>
  pending: { take(): Pending | null; drop(): boolean }
  /** Pages JARVIS may read: those the user named, and those a trusted list gave him. The model cannot add any. */
  pages: { allow(urls: string[]): void; has(url: string): boolean }
  /** Things only the running app can do. Missing in tests. */
  host?: Host
}
export interface Host {
  /** Starts a session of this many minutes, or ends it with null. */
  focus(minutes: number | null): string
  /** Starts a quiet time of this many minutes, asks how long with 0, or ends it with null. */
  quiet?(minutes: number | null): string
  copy(text: string): void
  /** Shows what the user copied. Returns only how many entries match, or null when it is switched off. */
  clips?(search: string): number | null
  /** Where the user keeps the code, as name/repository. */
  repository?(): string
  /** Takes a picture of the screen and asks the chosen AI about it. */
  see(question: string, signal: AbortSignal): Promise<string>
  /** Starts watching the screen live, or stops. Returns what to say. */
  watch?(on: boolean, until?: string): string
  /** Shows a story on the map, or closes it with null. */
  map(story: MapStory | null): void
  /** Lets the user pick files for the iPhone. Returns what to say. */
  sendFile?(): string
  /** The iPhone's screen here, or something for the iPhone. Returns what to say. */
  iphone?(action: 'show' | 'hide' | 'text' | 'link' | 'ask', text: string): string
  /** Starts an agent. Returns what to say. */
  agent?(id: string, task: string): string
  search?(query: string, signal: AbortSignal): Promise<{ answer: string; sources: { title: string; url: string }[] }>
  /** Shows files that fit. Returns how many. */
  findFiles?(query: FileQuery): Promise<FileHit[]>
  rules?: { all(): Rule[]; add(rule: Omit<Rule, 'id'>): string; remove(name: string): string }
  doctor?(): Promise<Finding[]>
  /** The request came from the iPhone. */
  phone?: true
  /** The apps the user has connected. */
  apps?: { list(): string[]; asks(app: string, action: AppAction): boolean; run(app: string, action: AppAction, ask: { text: string; to?: string; signal: AbortSignal }): Promise<{ said: string; items?: unknown; open?: string }> }
  /** Opens the gallery. Returns how many projects there are. */
  projects?(): number
  /** Projects that go to the Recycle Bin. Remove says why it did not work. */
  bin?: { find(name: string): string | null; remove(project: string): Promise<string | null> }
  /** Asks the chosen AI about the open document. */
  document?(question: string, signal: AbortSignal): Promise<unknown>
  /** Flies to these stops between the universe and a quark. */
  scale(ids: string[]): void
  /** Opens the map with what happens right now. */
  live?(show: LiveName[]): void
  themes?: { own(): OwnTheme[]; use(id: string): void; make(theme: Omit<OwnTheme, 'id'>): void }
  screenTime?: { on(): boolean; log(): UsageLog; limits(): Limit[]; setLimits(limits: Limit[]): void }
}

/** Returned instead of acting, when the user has to agree first. */
export class NeedsConfirmation {
  constructor(readonly summary: string, readonly execute: () => Promise<unknown>) {}
}
interface Pending { summary: string; execute: () => Promise<unknown>; turn: number }

export interface Tool<S extends z.ZodObject = z.ZodObject> {
  name: string
  description: string
  input: S
  /** How many characters of the answer the model gets. */
  limit?: number
  run(input: z.infer<S>, context: ToolContext): Promise<unknown>
}
export const defineTool = <S extends z.ZodObject>(tool: Tool<S>): Tool => tool as unknown as Tool

const ADDRESS = /(?:https?:\/\/|(?<![@\w.-]))[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}(?::\d+)?(?:\/[^\s<>"']*)?/gi
/** Addresses count as the same with or without https, www, a last slash and a last full stop. */
const plain = (url: string) => url.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/#.*$/, '').replace(/[/.,;:!?)\]]+$/, '')

const REFUSAL = /^\W*(no|nope|nah|don'?t|do not|cancel|stop|never ?mind|leave it)\b/i

export class ToolBox {
  private pending: Pending | null = null
  private turn = 0
  /** How many tools have been used since the app started. */
  calls = 0
  readonly uses = new Map<string, number>()
  private readonly tools = new Map<string, Tool>()
  private readonly cachedSpecs: ToolSpec[]
  private allowed: string[] = []

  constructor(tools: Tool[], private readonly base: Omit<ToolContext, 'signal' | 'pending' | 'pages'>, private readonly enabled: (name: string) => boolean = () => true) {
    for (const tool of tools) {
      if (this.tools.has(tool.name)) throw new Error(`Two tools are called ${tool.name}`)
      this.tools.set(tool.name, tool)
    }
    this.cachedSpecs = tools.map((t) => {
      const { $schema: _, ...parameters } = z.toJSONSchema(t.input, { io: 'input' }) as Record<string, unknown>
      // That a text must not be empty is checked here, so the AI need not read it every time.
      return { name: t.name, description: t.description, parameters: JSON.parse(JSON.stringify(parameters, (k, v) => k === 'minLength' && typeof v === 'number' ? undefined : v)) }
    })
  }

  /** The tools the user has left switched on. */
  specs(): ToolSpec[] { return this.cachedSpecs.filter((t) => this.enabled(t.name)) }
  all(): ToolSpec[] { return this.cachedSpecs }

  /** An unanswered request lapses after the user's next message, and a plain "no" ends it at once. */
  newUserMessage(text: string, byUser = true): void {
    this.turn++
    this.allow(text.match(ADDRESS) ?? [])
    // A scheduled workflow is not an answer to a question.
    if (!byUser) this.pending = null
    if (this.pending && (this.pending.turn !== this.turn - 1 || REFUSAL.test(text))) this.pending = null
  }

  /** What is waiting for a yes or no to the last question. */
  get waiting(): string | null { return this.pending?.turn === this.turn ? this.pending.summary : null }
  private allow(urls: string[]): void { this.allowed = [...this.allowed, ...urls.map(plain).flatMap((u) => [u, u.replace(/\/?\?.*$/, '')])].slice(-60) }

  async run(name: string, rawArguments: string, signal: AbortSignal, limit?: number): Promise<string> {
    const tool = this.tools.get(name)
    if (!tool) return reply({ error: `There is no tool called ${name}.` })
    if (!this.enabled(name)) return reply({ error: `The user has switched ${name} off.` })
    let input: unknown
    try { input = rawArguments.trim() ? JSON.parse(rawArguments) : {} } catch { return reply({ error: 'The arguments were not valid JSON.' }) }
    const parsed = tool.input.safeParse(input ?? {})
    if (!parsed.success) return reply({ error: `Invalid input: ${z.prettifyError(parsed.error)}` })
    this.calls++
    this.uses.set(name, (this.uses.get(name) ?? 0) + 1)
    try {
      const result = await tool.run(parsed.data, {
        ...this.base,
        signal,
        pages: { allow: (urls) => this.allow(urls), has: (url) => this.allowed.includes(plain(url)) },
        pending: {
          // The model cannot approve its own request: the user must have spoken since.
          take: () => {
            const p = this.pending && this.pending.turn < this.turn ? this.pending : null
            if (p) this.pending = null
            return p
          },
          drop: () => { const had = this.pending !== null; this.pending = null; return had }
        }
      })
      if (result instanceof NeedsConfirmation) {
        this.pending = { summary: result.summary, execute: result.execute, turn: this.turn }
        return reply({ status: 'confirmation_required', not_done_yet: result.summary, next: 'Ask the user to confirm.' })
      }
      return reply(result ?? { ok: true }, limit ?? tool.limit)
    } catch (error) {
      if (signal.aborted) throw error
      return reply({ error: error instanceof Error ? error.message : 'The tool failed.' })
    }
  }
}

const reply = (value: unknown, limit = 4000): string => {
  const text = JSON.stringify(value)
  return text.length > limit ? `${text.slice(0, limit)}… (shortened)` : text
}
