interface Item { text: string; buffer: AudioBuffer | null }
interface Handlers { onSentence(text: string, spoken: boolean): void; onDone(turn: number, expectsReply: boolean): void }

const PAUSE = 0.14

/** Plays sentences strictly in order, scheduled on the audio clock so there are no gaps from timers. */
export class Player {
  private readonly context = new AudioContext()
  private readonly gain = this.context.createGain()
  private readonly analyser = this.context.createAnalyser()
  private readonly samples = new Float32Array(1024)
  private turn = 0
  private items = new Map<number, Promise<Item>>()
  private next = 0
  private pumping = false
  private clock = 0
  private started = 0
  private sources = new Set<AudioBufferSourceNode>()
  private timers = new Set<ReturnType<typeof setTimeout>>()
  private end: { count: number; expectsReply: boolean } | null = null

  constructor(private readonly on: Handlers) {
    this.analyser.fftSize = 1024
    this.analyser.smoothingTimeConstant = 0
    this.gain.connect(this.analyser).connect(this.context.destination)
  }

  set volume(value: number) { this.gain.gain.value = value }
  async setSpeaker(id: string): Promise<void> {
    const context = this.context as AudioContext & { setSinkId?(id: string): Promise<void> }
    try { await context.setSinkId?.(id === 'default' ? '' : id) } catch { await context.setSinkId?.('').catch(() => {}) }
  }

  begin(turn: number): void { this.stop(); this.turn = turn }

  add(turn: number, index: number, text: string, audio: Uint8Array | null): void {
    if (turn !== this.turn) return
    this.items.set(index, this.decode(text, audio))
    void this.pump()
  }
  /** Returns false for a turn that is not being played. */
  finish(turn: number, count: number, expectsReply: boolean): boolean {
    if (turn !== this.turn) return false
    this.end = { count, expectsReply }
    this.checkEnd()
    return true
  }

  /** Silences everything at once and reports how many sentences had been started. */
  stop(): number {
    const heard = this.started
    for (const s of this.sources) { s.onended = null; try { s.stop() } catch { /* not started */ } s.disconnect() }
    for (const t of this.timers) clearTimeout(t)
    this.sources.clear()
    this.timers.clear()
    this.items = new Map()
    this.next = this.started = this.clock = 0
    this.turn = 0
    this.end = null
    return heard
  }

  /** The loudness being played right now, about 0 to 1. */
  level(): number {
    if (!this.sources.size) return 0
    this.analyser.getFloatTimeDomainData(this.samples)
    let sum = 0
    for (const s of this.samples) sum += s * s
    const volume = Math.max(0.05, this.gain.gain.value)
    return Math.min(1, (Math.sqrt(sum / this.samples.length) / volume) * 4.5)
  }

  private async decode(text: string, audio: Uint8Array | null): Promise<Item> {
    if (!audio?.length) return { text, buffer: null }
    try {
      const copy = audio.slice().buffer as ArrayBuffer
      return { text, buffer: trim(await this.context.decodeAudioData(copy), this.context) }
    } catch { return { text, buffer: null } }
  }

  private async pump(): Promise<void> {
    if (this.pumping) return
    this.pumping = true
    try {
      for (let item = this.items.get(this.next); item; item = this.items.get(this.next)) {
        const queue = this.items
        const { text, buffer } = await item
        if (queue !== this.items) continue
        if (this.context.state === 'suspended') await this.context.resume()
        if (queue !== this.items) continue
        this.items.delete(this.next++)
        this.schedule(text, buffer)
      }
    } finally { this.pumping = false }
  }

  private schedule(text: string, buffer: AudioBuffer | null): void {
    const now = this.context.currentTime
    const start = Math.max(now + 0.02, this.clock)
    const length = buffer?.duration ?? Math.min(7, Math.max(1.4, text.length * 0.05))
    this.clock = start + length + (buffer ? PAUSE : 0)
    this.after(start - now, () => { this.started++; this.on.onSentence(text, buffer !== null) })
    if (!buffer) { this.after(start + length - now, () => this.checkEnd()); return }
    const source = this.context.createBufferSource()
    source.buffer = buffer
    source.connect(this.gain)
    source.onended = () => { this.sources.delete(source); this.checkEnd() }
    source.start(start)
    this.sources.add(source)
  }
  private after(seconds: number, action: () => void): void {
    const timer = setTimeout(() => { this.timers.delete(timer); action() }, Math.max(0, seconds * 1000))
    this.timers.add(timer)
  }
  private checkEnd(): void {
    if (!this.end || this.next < this.end.count || this.sources.size || this.timers.size) return
    const { turn } = this
    const { expectsReply } = this.end
    this.stop()
    this.on.onDone(turn, expectsReply)
  }
}

/** Removes the silence that MP3 encoding adds at both ends. */
function trim(buffer: AudioBuffer, context: AudioContext): AudioBuffer {
  const data = buffer.getChannelData(0)
  let from = 0
  let to = data.length - 1
  while (from < to && Math.abs(data[from]!) < 0.004) from++
  while (to > from && Math.abs(data[to]!) < 0.004) to--
  from = Math.max(0, from - Math.round(buffer.sampleRate * 0.015))
  to = Math.min(data.length, to + Math.round(buffer.sampleRate * 0.05))
  if (to - from < 200 || to - from > data.length * 0.98) return buffer
  const out = context.createBuffer(buffer.numberOfChannels, to - from, buffer.sampleRate)
  for (let c = 0; c < buffer.numberOfChannels; c++) out.copyToChannel(buffer.getChannelData(c).subarray(from, to), c)
  return out
}
