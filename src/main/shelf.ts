import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, sep } from 'node:path'
import { z } from 'zod'
import { APP_IDS } from '../shared/apps'
import { ruleSchema } from '../shared/rules'
import { FILE_KINDS, type Agent, type FileHit, type FileQuery, type Finding, type LimitRow, type Project } from '../shared/types'
import type { FocusEntry } from '../shared/weekly'
import type { Rule, RuleInput } from '../shared/rules'
import type { UsageLog } from '../shared/usage'

const name = z.string().min(1).max(60)
const ask = z.discriminatedUnion('do', [
  z.object({ do: z.literal('all') }),
  z.object({ do: z.literal('cover'), name }), z.object({ do: z.literal('play'), name }), z.object({ do: z.literal('undo'), name }), z.object({ do: z.literal('delete'), name }),
  z.object({ do: z.literal('build'), agent: z.enum(['coding', 'team', 'research']), task: z.string().trim().min(1).max(4000) }),
  z.object({ do: z.literal('files'), query: z.object({ words: z.string().max(100), kind: z.enum(FILE_KINDS).optional(), days: z.number().int().min(1).max(3650).optional() }) }),
  z.object({ do: z.literal('file'), id: z.string().max(60) }),
  z.object({ do: z.literal('rule'), rule: ruleSchema }), z.object({ do: z.literal('unrule'), id: z.string().max(60) }),
  z.object({ do: z.literal('doctor') }),
  z.object({ do: z.literal('connect'), id: z.enum(APP_IDS as [string, ...string[]]), fields: z.record(z.string().max(30), z.string().max(2000)) }), z.object({ do: z.literal('disconnect'), id: z.enum(APP_IDS as [string, ...string[]]) }), z.object({ do: z.literal('try'), id: z.enum(APP_IDS as [string, ...string[]]) })
])
export interface ShelfParts {
  enabled: (tool: string) => boolean
  all: () => { projects: Project[]; agents: Agent[]; rules: Rule[]; apps: string[]; limits: LimitRow[]; focus: FocusEntry[]; usage: UsageLog | null }
  cover: (name: string) => Buffer | null
  folder: (name: string) => string | null
  page: (name: string) => string | null
  undo: (name: string) => string | null
  remove: (name: string) => Promise<string | null>
  build: (agent: string, task: string) => string
  files: (query: FileQuery) => Promise<FileHit[]>
  file: (id: string) => Promise<string>
  saveRule: (rule: RuleInput) => string | null
  deleteRule: (id: string) => void
  doctor: () => Promise<Finding[]>
  connect: (id: string, fields: Record<string, string>) => Promise<string | null>
  disconnect: (id: string) => void
  tryApp: (id: string) => Promise<string>
}
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8' }
const HOURS = 2 * 3_600_000

/** What the iPhone app shows and does with the agents, files, rules and connected apps of this computer. */
export class Shelf {
  /** Addresses that open one project for a while. Nobody can guess them. */
  private readonly open = new Map<string, { name: string; until: number }>()
  constructor(private readonly o: ShelfParts) {}
  private may(tool: string): void { if (!this.o.enabled(tool)) throw new Error('That ability is switched off in JARVIS on the computer.') }
  private fail(why: string | null): { ok: true } { if (why) throw new Error(why); return { ok: true } }

  async handle(input: unknown): Promise<unknown> {
    const a = ask.parse(input)
    switch (a.do) {
      case 'all': return this.o.all()
      case 'cover': return { jpeg: this.o.cover(a.name)?.toString('base64') ?? null }
      case 'play': {
        if (!this.o.page(a.name)) throw new Error('That project has no page to open.')
        const now = Date.now(), token = randomBytes(18).toString('base64url')
        for (const [key, one] of this.open) if (one.until < now || one.name === a.name) this.open.delete(key)
        this.open.set(token, { name: a.name, until: now + HOURS })
        const page = this.o.page(a.name)!.slice(this.o.folder(a.name)!.length + 1).split(sep).map(encodeURIComponent).join('/')
        return { path: `/play/${token}/${page}` }
      }
      case 'undo': return this.fail(this.o.undo(a.name))
      case 'delete': return this.fail(await this.o.remove(a.name))
      case 'build': this.may('start_agent'); return { said: this.o.build(a.agent, a.task) }
      case 'files': this.may('find_files'); return this.o.files(a.query)
      case 'file': this.may('find_files'); this.may('send_file'); return { said: await this.o.file(a.id) }
      case 'rule': this.may('automatic_rule'); return this.fail(this.o.saveRule(a.rule))
      case 'unrule': this.o.deleteRule(a.id); return { ok: true }
      case 'doctor': this.may('pc_doctor'); return this.o.doctor()
      case 'connect': this.may('connected_app'); return this.fail(await this.o.connect(a.id, a.fields))
      case 'disconnect': this.o.disconnect(a.id); return { ok: true }
      case 'try': this.may('connected_app'); return { said: await this.o.tryApp(a.id) }
    }
  }

  /** One file of a project that was opened for the iPhone. The page may not talk to any other computer. */
  serve(request: IncomingMessage, response: ServerResponse): void {
    const no = () => { response.writeHead(404, { 'Cache-Control': 'no-store' }).end() }
    try {
      const [, , token = '', ...rest] = new URL(request.url ?? '/', 'http://x').pathname.split('/'), one = this.open.get(token)
      const base = one && one.until > Date.now() ? this.o.folder(one.name) : null, parts = rest.map(decodeURIComponent)
      if (!base || !parts.length || parts.some((p) => !p || p.startsWith('.') || /[\\/:\0]/.test(p))) return no()
      const file = join(base, ...parts), type = TYPES[extname(file).toLowerCase()]
      if (!type || !existsSync(file) || !lstatSync(file).isFile() || lstatSync(file).size > 5_000_000 || !realpathSync(file).startsWith(realpathSync(base) + sep)) return no()
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" })
      response.end(readFileSync(file))
    } catch { no() }
  }
  close(): void { this.open.clear() }
}
