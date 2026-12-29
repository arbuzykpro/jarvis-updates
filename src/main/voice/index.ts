import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { OWN_VOICES, type OwnVoiceName, type OwnVoiceStatus } from '../../shared/ownvoice'
import { AppError } from '../errors'
import type { VoiceJob, VoiceReply } from './worker'

/** Kokoro 82M (Apache-2.0), pinned to one version. Every file must match its fingerprint. */
export const SOURCE = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/'
export const VOICE_FILES = [
  { name: 'model.onnx', from: 'onnx/model_quantized.onnx', size: 92_361_116, sha256: 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478' },
  { name: 'daniel.bin', from: 'voices/bm_daniel.bin', size: 522_240, sha256: '6b3194bbceffb746733cbc22c8f593dd44e401a71d53895a2dca891bc595a1e8' },
  { name: 'fable.bin', from: 'voices/bm_fable.bin', size: 522_240, sha256: 'f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1' },
  { name: 'george.bin', from: 'voices/bm_george.bin', size: 522_240, sha256: 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc' },
  { name: 'lewis.bin', from: 'voices/bm_lewis.bin', size: 522_240, sha256: 'b8f671cef828c30e66fdf0b0756a76bba58f6bb3398cbbf27058642acbcedb97' }
]
/** Ukrainian: a Piper voice, public domain, pinned as well. */
export const UKRAINIAN_FILES = [{ name: 'model.onnx', from: 'https://huggingface.co/rhasspy/piper-voices/resolve/b35e8d70c72a6e090b48d2886a80bce91d8a9593/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx', size: 76_735_663, sha256: '7920419ac5f6fd8b6450520f24b52ed5a319cb53dd018fbcd71c9e079cbac84f' }]
const SERVICE = 'JARVIS voice'
/** The model needs a few hundred megabytes, so it leaves the memory when he has been silent for a while. */
const REST_MS = 10 * 60_000
const START_MS = 40_000

/** The process that makes the sounds. Electron's utilityProcess fits; tests use a stand-in. */
export interface Helper { postMessage(job: VoiceJob): void; on(event: 'message', listener: (reply: VoiceReply) => void): unknown; on(event: 'exit', listener: () => void): unknown; kill(): unknown }
interface Waiting { job: VoiceJob; signal: AbortSignal; done(wav: Uint8Array): void; fail(error: unknown): void }

export class OwnVoice {
  private percent = 0
  private loading: Promise<void> | null = null
  private error: string | null = null
  private complete: boolean
  private helper: Helper | null = null
  private ready = false
  private current: Waiting | null = null
  private readonly queue: Waiting[] = []
  private timer: NodeJS.Timeout | undefined
  private rest: NodeJS.Timeout | undefined
  private next = 0

  constructor(private readonly o: { dir: string; start(threads: number): Helper; changed(status: OwnVoiceStatus): void; fetcher?: typeof fetch; files?: typeof VOICE_FILES; restMs?: number }) {
    this.complete = this.files.every((f) => this.has(f))
  }
  private get files() { return this.o.files ?? VOICE_FILES }
  private has(f: { name: string; size: number }): boolean { const p = join(this.o.dir, f.name); return existsSync(p) && statSync(p).size === f.size }

  get installed(): boolean { return this.complete }
  status(): OwnVoiceStatus { return { state: this.loading ? 'loading' : this.complete ? 'ready' : 'missing', percent: this.percent, error: this.error } }

  /** Downloads what is missing. A file counts only when its fingerprint is right. */
  download(): Promise<void> {
    if (this.complete) return Promise.resolve()
    this.error = null
    this.percent = 0
    this.loading ??= this.fetchAll().then(() => { this.complete = true }, async (error) => {
      this.error = /ENOSPC/.test(String(error)) ? 'There is not enough space on the disk.' : error instanceof Error && error.message === 'damaged' ? 'The download arrived damaged. Please try again.' : 'The download did not work. Check the internet connection and try again.'
      console.error('[voice download]', error)
    }).finally(() => { this.loading = null; this.o.changed(this.status()) })
    this.o.changed(this.status())
    return this.loading
  }
  private async fetchAll(): Promise<void> {
    mkdirSync(this.o.dir, { recursive: true })
    const total = this.files.reduce((n, f) => n + f.size, 0)
    let had = 0
    for (const f of this.files) {
      const target = join(this.o.dir, f.name)
      if (!this.has(f)) {
        const part = `${target}.part`
        const stop = new AbortController()
        let idle: NodeJS.Timeout | undefined
        const alive = () => { clearTimeout(idle); idle = setTimeout(() => stop.abort(), 30_000) }
        try {
          alive()
          const response = await (this.o.fetcher ?? fetch)(f.from.startsWith('https:') ? f.from : SOURCE + f.from, { signal: stop.signal })
          if (!response.ok || !response.body) throw new Error(`status ${response.status}`)
          let got = 0
          const count = new Transform({ transform: (chunk: Buffer, _e, next) => {
            alive()
            got += chunk.length
            if (got > f.size) return next(new Error('damaged'))
            const now = Math.floor(((had + got) / total) * 100)
            if (now !== this.percent) { this.percent = now; this.o.changed(this.status()) }
            next(null, chunk)
          } })
          await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), count, createWriteStream(part))
          const hash = createHash('sha256')
          await pipeline(createReadStream(part), hash)
          if (hash.digest('hex') !== f.sha256) throw new Error('damaged')
          await rename(part, target)
        } finally { clearTimeout(idle); await rm(part, { force: true }).catch(() => {}) }
      }
      had += f.size
    }
  }

  /** Gets the model into memory, so that the first words come sooner. */
  warm(): void { if (this.complete) this.wake() }

  speak(text: string, name: OwnVoiceName, signal: AbortSignal): Promise<Uint8Array> {
    if (!this.complete) return Promise.reject(new AppError('missing-key', SERVICE))
    const { mix, speed } = OWN_VOICES[name]
    return new Promise((done, fail) => {
      if (signal.aborted) return fail(signal.reason)
      const w: Waiting = { job: { id: ++this.next, text, mix, speed }, signal, done, fail }
      signal.addEventListener('abort', () => { const i = this.queue.indexOf(w); if (i >= 0) this.queue.splice(i, 1); fail(signal.reason) }, { once: true })
      this.queue.push(w)
      this.wake()
      this.work()
    })
  }

  private wake(): void {
    clearTimeout(this.rest)
    this.rest = setTimeout(() => { if (!this.current && !this.queue.length) this.stop() }, this.o.restMs ?? REST_MS)
    this.rest.unref?.()
    if (this.helper) return
    // Half of the processor at most, so that a game keeps running.
    const helper = this.o.start(Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2))))
    this.helper = helper
    this.ready = false
    this.timer = setTimeout(() => this.broke('start took too long'), START_MS)
    helper.on('message', (reply) => {
      if (this.helper !== helper) return
      if ('ready' in reply) { clearTimeout(this.timer); this.ready = true; this.work(); return }
      if ('failed' in reply) { this.broke(reply.failed); return }
      const now = this.current
      if (now?.job.id !== reply.id) return
      clearTimeout(this.timer)
      this.current = null
      if ('wav' in reply) now.done(reply.wav)
      else { console.error('[own voice]', reply.error); now.fail(new AppError('server', SERVICE)) }
      this.work()
    })
    helper.on('exit', () => { if (this.helper === helper) this.broke('the process ended') })
  }
  private work(): void {
    if (!this.ready || this.current || !this.helper) return
    const w = this.queue.shift()
    if (!w) return
    this.current = w
    this.timer = setTimeout(() => this.broke('speaking took too long'), START_MS)
    this.helper.postMessage(w.job)
  }
  private broke(why: string): void {
    console.error('[own voice]', why)
    const failed = [...(this.current ? [this.current] : []), ...this.queue.splice(0)]
    this.stop()
    for (const w of failed) w.fail(new AppError('server', SERVICE))
  }
  stop(): void {
    clearTimeout(this.timer)
    clearTimeout(this.rest)
    const helper = this.helper
    this.helper = null
    this.current = null
    this.ready = false
    helper?.kill()
  }
}
