export const RATE = 16000
export const FRAME = 512
const frames = (ms: number) => Math.ceil((ms / 1000) * RATE / FRAME)

export type SegmentMode = 'off' | 'listen' | 'barge'
export type SegmentEvent = { type: 'speech' } | { type: 'barge' } | { type: 'timeout' } | { type: 'utterance'; samples: Float32Array }

const START = 0.5
const STOP = 0.35
const BARGE = 0.85
const START_FRAMES = 3
/** Interrupting needs a longer, clearer sound, so that a cough or leftover echo is not enough. */
const BARGE_FRAMES = frames(280)
const BARGE_RMS = 0.012
const WAIT = frames(7000)
const LONGEST = frames(40_000)
const SHORTEST = frames(200)
const PREROLL = frames(500)
const TAIL = frames(200)

/** Decides where speech starts and ends, from one voice probability per 32 ms frame. */
export class Segmenter {
  mode: SegmentMode = 'off'
  private silence = frames(600)
  /** How long a pause may last, in milliseconds, before the sentence counts as finished. */
  set pause(ms: number) { this.silence = frames(ms) }
  private before: Float32Array[] = []
  private kept: Float32Array[] = []
  private speaking = false
  private run = 0
  private quiet = 0
  private voiced = 0
  private waited = 0

  setMode(mode: SegmentMode): void {
    this.mode = mode
    this.kept = []
    this.before = []
    this.speaking = false
    this.run = this.quiet = this.voiced = this.waited = 0
  }

  feed(frame: Float32Array, probability: number, rms: number): SegmentEvent | null {
    if (this.mode === 'off') return null
    if (!this.speaking) {
      this.before.push(frame)
      if (this.before.length > PREROLL) this.before.shift()
      const barge = this.mode === 'barge'
      const hit = barge ? probability > BARGE && rms > BARGE_RMS : probability > START
      this.run = hit ? this.run + 1 : 0
      if (this.run >= (barge ? BARGE_FRAMES : START_FRAMES)) {
        this.speaking = true
        this.mode = 'listen'
        this.voiced = this.run
        this.quiet = 0
        this.kept = this.before
        this.before = []
        return { type: barge ? 'barge' : 'speech' }
      }
      if (!barge && ++this.waited > WAIT) {
        this.setMode('off')
        return { type: 'timeout' }
      }
      return null
    }
    this.kept.push(frame)
    if (probability > STOP) { this.quiet = 0; this.voiced++ } else this.quiet++
    return this.quiet >= this.silence || this.kept.length >= LONGEST ? this.finish() : null
  }

  /** Ends the recording now. Too little speech counts as nothing said. */
  finish(): SegmentEvent {
    const { kept, voiced, quiet, speaking } = this
    this.setMode('off')
    if (!speaking || voiced < SHORTEST) return { type: 'timeout' }
    const used = kept.slice(0, kept.length - Math.max(0, quiet - TAIL))
    const samples = new Float32Array(used.length * FRAME)
    used.forEach((f, i) => samples.set(f, i * FRAME))
    return { type: 'utterance', samples }
  }
}

export function encodeWav(samples: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, samples.length * 2, true)
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true))
  return buffer
}
