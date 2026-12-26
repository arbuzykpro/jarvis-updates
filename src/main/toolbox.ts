import { z } from 'zod'
import type { DataStore } from './data'
import type { ToolSpec } from './chat'

/** What a tool may use. Nothing here gives access to a shell. */
export interface ToolContext {
  data: DataStore
  signal: AbortSignal
  openExternal: (url: string) => Promise<void>
  pending: { take(): Pending | null; drop(): boolean }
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
  run(input: z.infer<S>, context: ToolContext): Promise<unknown>
}
export const defineTool = <S extends z.ZodObject>(tool: Tool<S>): Tool => tool as unknown as Tool

const REFUSAL = /^\W*(no|nope|nah|don'?t|do not|cancel|stop|never ?mind|leave it)\b/i

export class ToolBox {
  private pending: Pending | null = null
  private turn = 0
  /** How many tools have been used since the app started. */
  calls = 0
  readonly uses = new Map<string, number>()
  private readonly tools = new Map<string, Tool>()
  private readonly cachedSpecs: ToolSpec[]

  constructor(tools: Tool[], private readonly base: Omit<ToolContext, 'signal' | 'pending'>, private readonly enabled: (name: string) => boolean = () => true) {
    for (const tool of tools) {
      if (this.tools.has(tool.name)) throw new Error(`Two tools are called ${tool.name}`)
      this.tools.set(tool.name, tool)
    }
    this.cachedSpecs = tools.map((t) => {
      const { $schema: _, ...parameters } = z.toJSONSchema(t.input, { io: 'input' }) as Record<string, unknown>
      return { name: t.name, description: t.description, parameters }
    })
  }

  /** The tools the user has left switched on. */
  specs(): ToolSpec[] { return this.cachedSpecs.filter((t) => this.enabled(t.name)) }
  all(): ToolSpec[] { return this.cachedSpecs }

  /** An unanswered request lapses after the user's next message, and a plain "no" ends it at once. */
  newUserMessage(text: string): void {
    this.turn++
    if (this.pending && (this.pending.turn !== this.turn - 1 || REFUSAL.test(text))) this.pending = null
  }

  async run(name: string, rawArguments: string, signal: AbortSignal): Promise<string> {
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
      return reply(result ?? { ok: true })
    } catch (error) {
      if (signal.aborted) throw error
      return reply({ error: error instanceof Error ? error.message : 'The tool failed.' })
    }
  }
}

const reply = (value: unknown): string => {
  const text = JSON.stringify(value)
  return text.length > 4000 ? `${text.slice(0, 4000)}… (shortened)` : text
}
