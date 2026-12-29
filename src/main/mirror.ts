import { createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { chacha20poly1305 } from '@noble/ciphers/chacha.js'
import type { MirrorPart } from '../shared/mirror'

/**
 * The iPhone's screen, sent by the part of the app that films it, straight to this computer.
 * Both sides add random bytes to the secret of the pairing, so every connection has its own key and nothing can be played back later.
 * Each record is a length and a sealed text. Its number is part of the seal, so none can be left out, repeated or swapped.
 */
const FROM_PHONE = 1, FROM_PC = 2
export const mirrorKey = (secret: Uint8Array, ours: Uint8Array, theirs: Uint8Array): Uint8Array => new Uint8Array(createHash('sha256').update('jarvis-mirror-1').update(secret).update(ours).update(theirs).digest())
export class Sealer {
  private count = 0
  constructor(private readonly key: Uint8Array, private readonly side: number) {}
  private next(): Uint8Array { const n = new Uint8Array(12); n[0] = this.side; new DataView(n.buffer).setBigUint64(4, BigInt(this.count++)); return n }
  close(plain: Uint8Array): Buffer { const box = chacha20poly1305(this.key, this.next()).encrypt(plain); const out = Buffer.alloc(4 + box.length); out.writeUInt32BE(box.length); out.set(box, 4); return out }
  open(box: Uint8Array): Uint8Array { return chacha20poly1305(this.key, this.next()).decrypt(box) }
}
const LIMIT = 4_000_000
const KINDS: Record<number, 'config' | 'key' | 'delta'> = { 4: 'config', 5: 'key', 6: 'delta' }
/** Told to the phone. */
const TELL = { hello: 1, whole: 2, stop: 3, beat: 4, news: 5, got: 6 }

export interface MirrorOptions {
  part(part: MirrorPart): void
  /** The phone's picture comes, or has ended. */
  live(on: boolean): void
}
export class Mirror {
  private readonly guests = new Set<Duplex>()
  private current: { tell(type: number, body?: Uint8Array): void; end(): void } | null = null
  private config: MirrorPart | null = null
  constructor(private readonly o: MirrorOptions) {}
  get on(): boolean { return this.current !== null }

  /** The caller has checked that it comes from a private network. */
  accept(secret: Uint8Array, _q: IncomingMessage, socket: Duplex, head: Buffer): void {
    if (this.guests.size >= 4) { socket.destroy(); return }
    this.guests.add(socket)
    const ours = randomBytes(32)
    let held: Buffer = Buffer.from(head)
    let ears: Sealer | null = null, mouth: Sealer | null = null
    let me: typeof this.current = null
    let heard = Date.now()
    const began = Date.now()
    const tell = (type: number, body: Uint8Array = new Uint8Array()) => { if (mouth && !socket.destroyed) socket.write(mouth.close(Buffer.concat([Buffer.from([type]), body]))) }
    const beat = setInterval(() => {
      if (Date.now() - heard > 10_000 || (!me && Date.now() - began > 5000)) { socket.destroy(); return }
      tell(TELL.beat)
    }, 2000)
    const over = () => {
      clearInterval(beat)
      this.guests.delete(socket)
      if (me && this.current === me) { this.current = null; this.config = null; this.o.live(false) }
      me = null
    }
    socket.on('close', over)
    socket.on('end', () => socket.destroy())
    socket.on('error', () => socket.destroy())
    socket.on('data', (piece: Buffer) => {
      held = held.length ? Buffer.concat([held, piece]) : piece
      try {
        if (!ears) {
          if (held.length < 32) return
          const key = mirrorKey(secret, ours, held.subarray(0, 32))
          ears = new Sealer(key, FROM_PHONE); mouth = new Sealer(key, FROM_PC)
          held = held.subarray(32)
        }
        while (held.length >= 4) {
          const size = held.readUInt32BE()
          // Until it has shown that it knows the secret, nobody may fill the memory here.
          if (size < 17 || size > (me ? LIMIT : 4096)) throw new Error('size')
          if (held.length < 4 + size) return
          const plain = ears.open(held.subarray(4, 4 + size))
          held = held.subarray(4 + size)
          heard = Date.now()
          if (!me) {
            if (plain[0] !== 1) throw new Error('hello')
            this.current?.end()
            this.config = null
            me = this.current = { tell, end: () => socket.destroy() }
            tell(TELL.hello)
            this.o.live(true)
          } else if (this.current === me) this.take(plain)
        }
      } catch { socket.destroy() }
    })
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: jarvis-mirror\r\n\r\n')
    socket.write(ours)
  }
  private take(plain: Uint8Array): void {
    const kind = KINDS[plain[0]!]
    if (!kind || plain.length < 7) return
    const seq = new DataView(plain.buffer, plain.byteOffset).getUint32(1)
    const part: MirrorPart = { kind, seq, turn: plain[5]!, data: plain.slice(6) }
    if (kind === 'config') this.config = part
    else { const number = Buffer.alloc(4); number.writeUInt32BE(seq); this.current?.tell(TELL.got, number) }
    this.o.part(part)
  }
  /** A window that has just been opened needs a whole picture first. */
  again(): void { if (this.config) this.o.part(this.config); this.current?.tell(TELL.whole) }
  /** Something waits for the phone. */
  news(): void { this.current?.tell(TELL.news) }
  /** Ends the filming on the phone too. */
  stop(): void {
    const now = this.current
    if (!now) return
    now.tell(TELL.stop)
    setTimeout(() => now.end(), 1500)
  }
  /** The pairing is gone. */
  drop(): void { for (const socket of [...this.guests]) socket.destroy() }
}
