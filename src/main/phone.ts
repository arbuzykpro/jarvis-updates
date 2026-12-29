import { voiceFor } from '../shared/ownvoice'
import type { Shelf } from './shelf'
import { randomBytes } from 'node:crypto'
import { statfsSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import QRCode from 'qrcode'
import { z } from 'zod'
import { LOG_KEY, mergeHabit } from '../shared/habits'
import { nextDue } from '../shared/repeat'
import { keyBytes, keyText, pairingCode, seal, sealBytes, unseal, type Pairing } from '../shared/seal'
import { Pace } from './eye'
import type { Mirror } from './mirror'
import type { PostBox } from './post'
import { TIERS, VideoPace, type Film, type ScreenVideo } from './video'
import { applyOps, LISTS, type Lists, type Op } from '../shared/sync'
import type { PhoneCode, PhoneStatus, Reminder, Settings } from '../shared/types'
import type { Alerts } from './alerts'
import type { DataStore } from './data'
import type { Exchange } from './exchange'
import type { Remote } from './remote'
import { NeedsConfirmation, type Tool, type ToolContext } from './toolbox'

export const PORT = 47821
const FRESH_MS = 5 * 60_000
/** Everything a phone may do here. Closing apps and power still need a yes on the phone. */
const ALLOWED = ['open_app', 'close_app', 'volume', 'media', 'power', 'system_status', 'copy_text', 'open_website', 'minimize', 'screen_time', 'find_files', 'automatic_rule', 'pc_doctor', 'connected_app', 'start_agent', 'delete_project']

const text = z.string().min(1).max(4000)
const base = { id: z.string().regex(/^[\w-]{1,60}$/), text }
const when = z.number().positive().max(8.64e15)
const ITEMS = {
  memories: z.object({ ...base, createdAt: when }),
  notes: z.object({ ...base, createdAt: when }),
  todos: z.object({ ...base, done: z.boolean(), createdAt: when, dueAt: when.optional(), doneAt: when.optional() }),
  habits: z.object({ ...base, text: z.string().min(1).max(300), createdAt: when, log: z.record(z.string().regex(LOG_KEY), z.number().int().min(0).max(99)).refine((l) => Object.keys(l).length <= 500) }),
  reminders: z.object({ ...base, kind: z.enum(['timer', 'reminder']), dueAt: when, repeat: z.enum(['daily', 'weekdays', 'weekly']).optional() }),
  workflows: z.object({ id: base.id, name: z.string().min(1).max(200), steps: z.array(z.string().min(1).max(2000)).min(1).max(50), say: z.array(z.string().max(60)).max(20).optional(), schedule: z.object({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), repeat: z.enum(['daily', 'weekdays']) }).optional(), lastRun: when.optional() })
}
const opsSchema = z.array(z.object({ list: z.enum(LISTS), id: base.id, item: z.unknown().optional() }).transform((o, c): Op => {
  if (o.item == null) return { list: o.list, id: o.id }
  const item = ITEMS[o.list].safeParse(o.item)
  if (item.success && item.data.id === o.id) return { list: o.list, id: o.id, item: item.data }
  c.addIssue('That entry is not valid.')
  return z.NEVER
})).max(5000)
const messageSchema = z.object({ id: z.string().min(8).max(80), at: z.number(), op: z.enum(['ping', 'sync', 'status', 'tool', 'confirm']), input: z.record(z.string(), z.unknown()).default({}) })

export interface PhoneOptions {
  data: DataStore
  tools: Tool[]
  context: Omit<ToolContext, 'signal' | 'pending' | 'pages'>
  enabled: (name: string) => boolean
  settings: () => Settings
  version: string
  /** One picture of the screen, as a JPEG. Throws when the user has not allowed that. */
  screen: (quiet?: boolean) => Promise<Buffer>
  /** The screen as a live film. */
  live?: { open(light: boolean, pictures?: boolean): void; alive?(): boolean; next(after: number, patience?: number): Promise<{ seq: number; jpeg: Buffer } | null>; tune?(level: number): void; close(): void; mouse(): { x: number; y: number }; /** Goes on watching for the JARVIS on the phone, and gives what was there before. */ watch(): Buffer[] }
  /** Films the live screen as real video, where this computer can. */
  video?: Pick<ScreenVideo, 'ready' | 'start' | 'where'>
  /** Makes speech with the JARVIS voice. Null only wakes it up and drops what the phone no longer needs. */
  speak?: (text: string | null) => Promise<Uint8Array | null>
  /** Files between here and the phone. */
  files?: Exchange
  /** The phone as a touchpad and keyboard. */
  remote?: Remote
  /** The phone's own screen, shown here. */
  mirror?: Pick<Mirror, 'accept' | 'drop'>
  /** What the user sends from here. */
  post?: Pick<PostBox, 'list' | 'done' | 'clear'>
  /** Projects, agents, files, rules and connected apps. */
  desk?: Shelf
  /** What the tools find is shown on the iPhone, not in a window here. */
  phoneHost?: ToolContext['host']
  /** News about this computer for the phone. */
  alerts?: Alerts
  /** Another port, for tests beside a running JARVIS. */
  port?: number
  /** Keeps the secret of the pairing, encrypted. */
  secret: { load(): string | null; save(key: string): void }
  /** The phone changed something, or was heard for the first time in a while. */
  changed: () => void
  connected: () => void
}

/** Lets the user's iPhone talk to this JARVIS over the home network. Only encrypted messages made with the scanned code are accepted. */
export class Phone {
  private key: Uint8Array | null = null
  private server: http.Server | null = null
  private error: string | null = null
  private lastSeen = 0
  private readonly seen = new Map<string, number>()
  private readonly confirmations = new Map<string, { until: number; execute: () => Promise<unknown> }>()

  constructor(private readonly o: PhoneOptions) {}

  status(): PhoneStatus { return { on: this.server !== null, error: this.error, lastSeen: this.lastSeen } }

  async start(): Promise<PhoneStatus> {
    if (this.server) return this.status()
    this.error = null
    try {
      const saved = this.o.secret.load()
      this.key = saved ? keyBytes(saved) : this.renew()
      const server = http.createServer((q, r) => void this.answer(q, r))
      server.requestTimeout = 30_000
      server.on('upgrade', (q, socket, head) => {
        if (!this.key || !this.o.mirror || q.method !== 'GET' || q.url !== '/mirror' || q.headers.origin || q.headers.upgrade !== 'jarvis-mirror' || !isPrivate(q.socket.remoteAddress ?? '')) { socket.destroy(); return }
        q.socket.setNoDelay(true)
        this.o.mirror.accept(this.key, q, socket, head)
      })
      await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(this.o.port ?? PORT, '0.0.0.0', done) })
      server.on('error', (error) => console.error('[phone]', error.message))
      this.server = server
    } catch (error) {
      this.error = (error as NodeJS.ErrnoException).code === 'EADDRINUSE' ? 'Another program uses the connection for the phone. If the separate JARVIS Link window is open, close it and try again.' : (error as Error).message
    }
    return this.status()
  }
  stop(): void {
    this.o.desk?.close()
    this.server?.close()
    this.server?.closeAllConnections()
    this.o.mirror?.drop()
    this.o.post?.clear()
    this.server = null
    this.error = null
    this.confirmations.clear()
  }
  /** Makes a new secret, so phones paired before are no longer accepted. */
  renew(): Uint8Array {
    this.key = new Uint8Array(randomBytes(32))
    this.o.mirror?.drop()
    this.o.post?.clear()
    this.o.secret.save(keyText(this.key))
    this.confirmations.clear()
    this.lastSeen = 0
    return this.key
  }
  code(): PhoneCode | null {
    if (!this.server || !this.key) return null
    const pairing: Pairing = { name: os.hostname(), hosts: hosts(), port: PORT, key: keyText(this.key) }
    const value = pairingCode(pairing)
    const { modules } = QRCode.create(value, { errorCorrectionLevel: 'L' })
    let path = ''
    for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) path += `M${x} ${y}h1v1h-1z`
    return { value, size: modules.size, path }
  }

  private async answer(q: http.IncomingMessage, r: http.ServerResponse): Promise<void> {
    const end = (code: number, body = '') => { r.writeHead(code, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); r.end(body) }
    // Web pages always name their origin, the app never does. Neither may anything outside the home or a private network ask.
    if (this.key && this.o.desk && q.method === 'GET' && q.url?.startsWith('/play/') && isPrivate(q.socket.remoteAddress ?? '')) { this.o.desk.serve(q, r); return }
    if (!this.key || q.method !== 'POST' || q.url !== '/jarvis' || q.headers.origin || !isPrivate(q.socket.remoteAddress ?? '')) { end(404); return }
    const parts: Buffer[] = []
    let size = 0
    try {
      for await (const part of q) { parts.push(part as Buffer); size += (part as Buffer).length; if (size > 4_000_000) { end(413); q.destroy(); return } }
    } catch { return }
    const key = this.key
    let message: z.infer<typeof messageSchema>
    try { message = messageSchema.parse(unseal(key, 'phone', Buffer.concat(parts).toString('utf8'))) } catch { end(403); return }
    const now = Date.now()
    for (const [id, at] of this.seen) if (at < now - 2 * FRESH_MS) this.seen.delete(id)
    const reply = (value: object) => end(200, seal(key, 'pc', { id: message.id, ...value }))
    if (Math.abs(now - message.at) > FRESH_MS) { reply({ ok: false, error: 'The clocks of the phone and the computer differ too much. Set both to automatic.' }); return }
    if (this.seen.has(message.id)) { end(409); return }
    this.seen.set(message.id, now)
    const first = !this.lastSeen
    this.lastSeen = now
    if (first) this.o.connected()
    try {
      const wish = message.op === 'tool' && message.input.name === 'live_screen' ? message.input.input as { action?: unknown; light?: unknown; video?: unknown } | undefined : undefined
      if (wish?.action === 'stream' && this.o.live) { this.mayLook(); await this.stream(key, message.id, wish.light === true, wish.video === true, r); return }
      reply({ ok: true, result: await this.run(message.op, message.input) })
    } catch (error) {
      reply({ ok: false, error: error instanceof z.ZodError ? 'The computer did not understand that request.' : error instanceof Error ? error.message : 'That did not work.' })
    }
  }

  private mayLook(): void { if (!this.o.enabled('see_screen')) throw new Error('Looking at the screen is switched off. On the computer, open JARVIS, then Settings, General, and switch on "May look at the screen".') }

  /** The live screen that is being sent now. */
  private film: { arrived(seq: number, sharp: boolean): void; end(): void } | null = null
  /**
   * The live screen as one answer that goes on until somebody ends it, so no time is lost with asking.
   * Only a few pictures are ever on their way: the phone confirms each, and until then newer ones replace those not yet sent.
   */
  private async stream(key: Uint8Array, id: string, light: boolean, video: boolean, r: http.ServerResponse): Promise<void> {
    const live = this.o.live!
    const pace = new Pace(light)
    const away = new Map<number, number>()
    let gone = false
    let wake = () => {}
    /** Takes over the confirmations while real video is sent. */
    let confirmed: ((seq: number, sharp: boolean) => void) | null = null
    const mine = {
      arrived: (seq: number, sharp: boolean) => {
        if (confirmed) { confirmed(seq, sharp); return }
        pace.sharp = sharp
        const at = away.get(seq)
        for (const one of away.keys()) if (one <= seq) away.delete(one)
        const level = at === undefined ? null : pace.arrived(Date.now() - at)
        if (level !== null) live.tune?.(level)
        wake()
      },
      end: () => { gone = true; wake() }
    }
    this.film?.end()
    this.film = mine
    const moving = video && this.o.video?.ready && live.alive ? this.o.video : null
    live.open(light, !moving)
    r.on('close', mine.end)
    r.on('error', mine.end)
    r.socket?.setNoDelay(true)
    r.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' })
    const send = (type: number, seq: number, body: Uint8Array) => {
      const { x, y } = live.mouse()
      const plain = Buffer.alloc(9 + body.length)
      plain.writeUInt8(type, 0); plain.writeUInt32BE(seq, 1); plain.writeUInt16BE(Math.round(x * 65535), 5); plain.writeUInt16BE(Math.round(y * 65535), 7)
      plain.set(body, 9)
      const sealed = sealBytes(key, id, plain)
      const head = Buffer.alloc(4)
      head.writeUInt32BE(sealed.length)
      r.write(Buffer.concat([head, sealed]))
    }
    let after = 0
    try {
      if (moving) {
        const shown = await this.moving(moving, light, send, r, () => gone, (take) => { confirmed = take })
        confirmed = null
        if (gone) return
        if (shown) throw new Error('The live screen was stopped on the computer.')
        live.open(light)
      }
      while (!gone) {
        if (away.size >= pace.room) {
          pace.blocked()
          const full = await new Promise<boolean>((done) => { const late = setTimeout(() => done(true), 7000); wake = () => { clearTimeout(late); done(false) } })
          if (full) break
          continue
        }
        const frame = await live.next(after, 800)
        if (gone) break
        if (frame) { after = frame.seq; away.set(frame.seq, Date.now()); send(1, frame.seq, frame.jpeg) } else send(2, 0, new Uint8Array())
        this.lastSeen = Date.now()
      }
    } catch (error) { if (!gone) send(3, 0, new TextEncoder().encode(error instanceof Error ? error.message : 'The live screen has ended.')) }
    finally {
      r.end()
      if (this.film === mine) { this.film = null; live.close() }
    }
  }

  /** Sends real video until somebody ends it. False when this computer cannot make any. */
  private async moving(video: NonNullable<PhoneOptions['video']>, light: boolean, send: (type: number, seq: number, body: Uint8Array) => void, r: http.ServerResponse, gone: () => boolean, listen: (take: (seq: number, sharp: boolean) => void) => void): Promise<boolean> {
    const pace = new VideoPace(light)
    const away = new Map<number, number>()
    let seq = 0
    let film: Film | null = null
    let busy = false
    let lost = false
    let over = false
    /** After a picture was left out, the next ones make sense only from a whole one on. */
    let whole = false
    let where = await video.where()
    /** The new film replaces the old one with its first picture, so there is no gap. */
    const change = async (): Promise<boolean> => {
      if (busy) return true
      busy = true
      const before = film
      let mine = true
      const next = await video.start(TIERS[pace.tier]!, where, (kind, data) => {
        if (!mine) return
        if (kind === 'config') { before?.stop(); away.clear(); send(4, 0, data); whole = true; return }
        if (gone() || (!whole && kind !== 'key')) return
        const oldest = away.values().next().value
        if (r.writableLength > 1_500_000 || (oldest !== undefined && Date.now() - oldest > 1500)) { if (whole) { whole = false; pace.stuck() } return }
        whole = true
        away.set(++seq, Date.now())
        send(kind === 'key' ? 5 : 6, seq, data)
      }, () => { mine = false; lost = true })
      busy = false
      if (over || gone()) { next?.stop(); return true }
      if (!next) return film !== null
      film = next
      lost = false
      return true
    }
    listen((one, sharp) => {
      pace.sharp = sharp
      const at = away.get(one)
      for (const n of away.keys()) if (n <= one) away.delete(n)
      if (busy) return
      // The line is clear again. Only a new film begins with a whole picture.
      if (!whole) { if (!away.size) void change(); return }
      if (at !== undefined && pace.arrived(Date.now() - at) !== null) void change()
    })
    if (!(await change())) return false
    try {
      for (let turn = 0; !gone(); turn++) {
        await new Promise((done) => setTimeout(done, 250))
        if (!this.o.live!.alive!()) return true
        this.lastSeen = Date.now()
        const oldest = away.values().next().value
        if (oldest !== undefined && Date.now() - oldest > 7000) return true
        if (turn % 2) send(2, 0, new Uint8Array())
        // The mouse went to another screen, or the film broke off, for example because the resolution changed.
        if (turn % 4 === 3 || lost) { const now = await video.where(); if ((now.id !== where.id || lost) && !busy) { where = now; if (!(await change())) return true } }
      }
      return true
    } finally { over = true; (film as Film | null)?.stop() }
  }

  private async run(op: string, input: Record<string, unknown>): Promise<unknown> {
    if (op === 'ping') return {}
    if (op === 'sync' && Array.isArray(input.posted)) this.o.post?.done(z.array(z.string().max(80)).max(50).parse(input.posted))
    if (op === 'sync') return { ...this.sync(opsSchema.parse(input.ops ?? [])), alerts: this.o.alerts?.since(z.number().min(0).catch(0).parse(input.alertsAfter)) ?? [], post: this.o.post?.list() ?? [] }
    if (op === 'status') {
      const disk = statfsSync(os.homedir())
      return { ...(await this.tool('system_status').run({}, this.context()) as object), disk_percent: Math.round(100 * (1 - disk.bavail / disk.blocks)) }
    }
    if (op === 'confirm') {
      const token = String(input.token)
      const action = this.confirmations.get(token)
      this.confirmations.delete(token)
      if (!action || action.until < Date.now()) throw new Error('That question has expired. Please ask again.')
      return action.execute()
    }
    if (input.name === 'see_screen') {
      if (!this.o.enabled('see_screen')) throw new Error('That ability is switched off in JARVIS on the computer.')
      // Older apps ask for one picture only.
      const live = this.o.live && (input.input as { live?: unknown } | undefined)?.live === true
      const earlier = live ? this.o.live!.watch() : []
      return { result: { jpeg: (await this.o.screen(live)).toString('base64'), ...(live ? { earlier: earlier.map((b) => b.toString('base64')) } : {}) } }
    }
    if (input.name === 'live_screen' && this.o.live) {
      this.mayLook()
      const { action, after, light, sharp } = z.object({ action: z.enum(['open', 'next', 'close', 'arrived']), after: z.number().int().min(0).default(0), light: z.boolean().default(false), sharp: z.boolean().default(false) }).parse(input.input ?? {})
      if (action === 'arrived') { this.film?.arrived(after, sharp); return { result: { ok: true } } }
      if (action === 'close') { this.o.live.close(); return { result: { ok: true } } }
      if (action === 'open') this.o.live.open(light)
      const frame = await this.o.live.next(after)
      return { result: { mouse: this.o.live.mouse(), ...(frame ? { seq: frame.seq, jpeg: frame.jpeg.toString('base64') } : {}) } }
    }
    if (input.name === 'speak' && this.o.speak) {
      const { text: line } = z.object({ text: z.string().trim().min(1).max(1000).optional() }).parse(input.input ?? {})
      const wav = await this.o.speak(line ?? null)
      return { result: wav ? { wav: Buffer.from(wav).toString('base64'), voice: voiceFor(line ?? '', 'en') ?? 'en' } : { ok: true } }
    }
    if (input.name === 'remote' && this.o.remote) {
      if (!this.o.settings().remote) throw new Error('The remote is switched off. On the computer, open JARVIS, then Settings, iPhone, and switch on "Use my iPhone as a remote".')
      return { result: await this.o.remote.handle(input.input) }
    }
    if (input.name === 'desk' && this.o.desk) return { result: await this.o.desk.handle(input.input) }
    if (/^file_(?:put|get|done)$/.test(String(input.name)) && this.o.files) {
      if (!this.o.enabled('send_file')) throw new Error('Sending files is switched off in JARVIS on the computer, under Tools.')
      return { result: await this.o.files.handle(String(input.name), input.input) }
    }
    const tool = this.tool(String(input.name))
    const result = await tool.run(tool.input.parse(input.input ?? {}), this.context())
    if (!(result instanceof NeedsConfirmation)) return { result: result ?? { ok: true } }
    const token = randomBytes(16).toString('hex')
    this.confirmations.set(token, { until: Date.now() + 3 * 60_000, execute: result.execute })
    return { confirm: result.summary, token }
  }
  private tool(name: string): Tool {
    const tool = ALLOWED.includes(name) ? this.o.tools.find((t) => t.name === name) : undefined
    if (!tool) throw new Error('The computer does not know that action.')
    if (name !== 'system_status' && !this.o.enabled(name)) throw new Error('That ability is switched off in JARVIS on the computer.')
    return tool
  }
  /** Things that belong to a conversation here, such as pages the user named, are not offered to the phone. */
  private context(): ToolContext {
    return { ...this.o.context, ...(this.o.phoneHost ? { host: this.o.phoneHost } : {}), signal: AbortSignal.timeout(20_000), pending: { take: () => null, drop: () => false }, pages: { allow: () => {}, has: () => false } }
  }

  /** Both sides now have the same memories, notes, tasks, reminders and routines. */
  private sync(ops: Op[]) {
    const { data } = this.o
    const lists = Object.fromEntries(LISTS.map((l) => [l, data[l].get()])) as unknown as Lists
    if (ops.length) {
      const now = Date.now()
      const after = applyOps(lists, ops)
      // Whatever came due before it arrived here has already rung on the phone.
      const late = new Set(ops.filter((o) => o.list === 'reminders' && o.item && (o.item as Reminder).dueAt <= now).map((o) => o.id))
      after.reminders = after.reminders.flatMap((r) => !late.has(r.id) ? [r] : r.repeat ? [{ ...r, dueAt: nextDue(r.dueAt, r.repeat, now) }] : [])
      const touched = new Set(ops.map((o) => o.list))
      if (touched.has('memories')) data.memories.set(after.memories)
      if (touched.has('notes')) data.notes.set(after.notes)
      if (touched.has('todos')) data.todos.set(after.todos)
      if (touched.has('reminders')) data.reminders.set(after.reminders)
      if (touched.has('habits')) data.habits.set(after.habits.map((h) => mergeHabit(lists.habits.find((o) => o.id === h.id), h, now)))
      if (touched.has('workflows')) {
        // When something last ran is known only here, and a new schedule must not start at once.
        after.workflows = after.workflows.map((w) => { const old = lists.workflows.find((o) => o.id === w.id); return w.schedule ? { ...w, lastRun: old?.schedule && old.schedule.time === w.schedule.time ? old.lastRun ?? now : now } : w })
        data.workflows.set(after.workflows)
      }
      Object.assign(lists, after, { habits: data.habits.get() })
      this.o.changed()
    }
    const { address, city, theme, ai } = this.o.settings()
    // The phone keeps these addresses, so it also finds this computer after a move or through Tailscale.
    return { lists, hosts: hosts(), waiting: 0, jarvis: { running: true, version: this.o.version }, settings: { address, city, theme, ai }, files: this.o.enabled('send_file') ? this.o.files?.list() ?? [] : [] }
  }
}

/** This computer's addresses: the name first, because it stays the same, then Wi-Fi, cable and Tailscale. */
function hosts(): string[] {
  const found = Object.entries(os.networkInterfaces()).filter(([name]) => !/vEthernet|VirtualBox|VMware|WSL|Loopback/i.test(name))
    .flatMap(([, list]) => (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address))
  return [`${os.hostname().toLowerCase()}.local`, ...new Set(found)].slice(0, 10)
}
export function isPrivate(address: string): boolean {
  const a = address.replace(/^::ffff:/, '')
  const [x = 0, y = 0] = a.split('.').map(Number)
  return /^\d+\.\d+\.\d+\.\d+$/.test(a) && (x === 10 || x === 127 || (x === 192 && y === 168) || (x === 172 && y >= 16 && y < 32) || (x === 100 && y >= 64 && y < 128))
}
