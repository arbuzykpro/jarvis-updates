import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { appendFile, mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { z } from 'zod'

/** One file may be this large. It travels in pieces, because each message is encrypted as a whole. */
export const MAX_FILE = 200 * 1024 * 1024
export const PIECE = 1024 * 1024
const STALE_MS = 10 * 60_000

export interface Outgoing { id: string; name: string; size: number; path: string }
interface Incoming { name: string; size: number; got: number; at: number; busy: boolean }

const id = z.string().regex(/^[\w-]{8,60}$/)
const putSchema = z.object({ id, name: z.string().min(1).max(300), size: z.number().int().min(0).max(MAX_FILE), offset: z.number().int().min(0), data: z.string().max(Math.ceil(PIECE / 3) * 4 + 4).regex(/^[A-Za-z0-9+/]*={0,2}$/) })
const getSchema = z.object({ id, offset: z.number().int().min(0).max(MAX_FILE) })

/** A plain file name that Windows accepts, whatever the phone sent. Never a path. */
export function safeName(name: string): string {
  const plain = name.split(/[\\/]/).pop()!.replace(/[<>:"|?*\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/^\.+/, '').replace(/[. ]+$/, '').trim()
  if (!plain) return 'File'
  const end = extname(plain).slice(0, 20)
  const stem = plain.slice(0, plain.length - extname(plain).length).slice(0, 120).replace(/[. ]+$/, '') || 'File'
  return `${/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(stem) ? `_${stem}` : stem}${end}`
}

export interface ExchangeOptions {
  /** Where files from the phone are kept. */
  folder: string
  /** Where they grow until they are complete. */
  temp: string
  /** The files waiting for the phone, kept across restarts. Only their places, never copies. */
  waiting: { get(): Outgoing[]; set(files: Outgoing[]): void }
  received: (name: string, path: string) => void
  taken: (name: string) => void
}

/** Files between this computer and the paired phone. Nothing is ever opened by itself. */
export class Exchange {
  private readonly incoming = new Map<string, Incoming>()
  constructor(private readonly o: ExchangeOptions) {}

  /** Puts files the user chose here in the queue. */
  async offer(paths: string[]): Promise<Outgoing[]> {
    const files: Outgoing[] = []
    for (const path of paths.slice(0, 20)) {
      const info = await stat(path).catch(() => null)
      const name = basename(path)
      if (!info?.isFile()) throw new Error(`${name} is not a file that can be sent.`)
      if (info.size > MAX_FILE) throw new Error(`${name} is larger than ${MAX_FILE / 1024 / 1024} MB.`)
      files.push({ id: randomUUID(), name, size: info.size, path })
    }
    this.o.waiting.set([...this.o.waiting.get(), ...files].slice(-50))
    return files
  }
  /** What waits for the phone, without telling it where the files are kept. */
  list(): Omit<Outgoing, 'path'>[] { return this.o.waiting.get().map(({ id, name, size }) => ({ id, name, size })) }
  /** Forgets what waits. The files themselves stay where they are. */
  clear(): void { this.o.waiting.set([]) }
  cancel(which: string): void { this.o.waiting.set(this.o.waiting.get().filter((f) => f.id !== which)) }

  /** The requests of the phone. Null when the name is not one of them. */
  async handle(name: string, input: unknown): Promise<unknown> {
    if (name === 'file_put') return this.put(putSchema.parse(input))
    if (name === 'file_get') return this.get(getSchema.parse(input))
    if (name === 'file_done') {
      const which = z.object({ id }).parse(input).id
      const file = this.o.waiting.get().find((f) => f.id === which)
      this.cancel(which)
      if (file) this.o.taken(file.name)
      return { ok: true }
    }
    return null
  }

  private async get(input: z.infer<typeof getSchema>): Promise<{ data: string; size: number }> {
    const file = this.o.waiting.get().find((f) => f.id === input.id)
    if (!file) throw new Error('That file is no longer waiting.')
    const handle = await open(file.path, 'r').catch(() => null)
    if (!handle) { this.cancel(file.id); throw new Error(`${file.name} is no longer where it was.`) }
    try {
      // Changed after it was chosen: pieces of two versions would not fit together.
      if ((await handle.stat()).size !== file.size) { this.cancel(file.id); throw new Error(`${file.name} has changed. Please send it again.`) }
      const part = Buffer.alloc(Math.min(PIECE, Math.max(0, file.size - input.offset)))
      let filled = 0
      while (filled < part.length) {
        const { bytesRead } = await handle.read(part, filled, part.length - filled, input.offset + filled)
        if (!bytesRead) throw new Error(`${file.name} could not be read.`)
        filled += bytesRead
      }
      return { data: part.toString('base64'), size: file.size }
    } finally { await handle.close() }
  }

  private async put(input: z.infer<typeof putSchema>): Promise<{ got: number; saved?: string }> {
    await this.tidy()
    const temp = join(this.o.temp, `${input.id}.part`)
    let file = this.incoming.get(input.id)
    if (!file) {
      if (input.offset) throw new Error('The beginning of that file is missing. Please send it again.')
      if (this.incoming.size >= 5) throw new Error('Too many files at once. Please wait a moment.')
      file = { name: safeName(input.name), size: input.size, got: 0, at: Date.now(), busy: false }
      this.incoming.set(input.id, file)
      await mkdir(this.o.temp, { recursive: true })
      await writeFile(temp, '')
    }
    if (file.busy || input.offset !== file.got || input.size !== file.size) throw new Error('That piece of the file does not fit. Please send it again.')
    file.busy = true
    try {
      const part = Buffer.from(input.data, 'base64')
      if (part.length > PIECE || file.got + part.length > file.size || (!part.length && file.size > file.got)) throw new Error('That piece of the file does not fit. Please send it again.')
      await appendFile(temp, part)
      file.got += part.length
      file.at = Date.now()
      if (file.got < file.size) return { got: file.got }
      await mkdir(this.o.folder, { recursive: true })
      const path = this.free(file.name)
      await rename(temp, path).catch(async (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EXDEV') throw error
        // Downloads may be on another drive.
        const { copyFile, constants } = await import('node:fs/promises')
        await copyFile(temp, path, constants.COPYFILE_EXCL)
        await rm(temp, { force: true })
      })
      this.incoming.delete(input.id)
      this.o.received(basename(path), path)
      return { got: file.got, saved: basename(path) }
    } catch (error) {
      this.incoming.delete(input.id)
      await rm(temp, { force: true }).catch(() => {})
      throw error
    } finally { file.busy = false }
  }
  /** Never replaces a file: "photo.jpg" becomes "photo (2).jpg". */
  private free(name: string): string {
    const end = extname(name)
    const stem = name.slice(0, name.length - end.length)
    for (let n = 1; ; n++) {
      const path = join(this.o.folder, n === 1 ? name : `${stem} (${n})${end}`)
      if (!existsSync(path)) return path
    }
  }
  /** Drops files whose sending was broken off. */
  private async tidy(): Promise<void> {
    for (const [key, file] of this.incoming) {
      if (file.busy || Date.now() - file.at < STALE_MS) continue
      this.incoming.delete(key)
      await rm(join(this.o.temp, `${key}.part`), { force: true }).catch(() => {})
    }
  }
}
