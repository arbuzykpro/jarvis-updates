/** Recognises words the user has taught him, by comparing how they sound. Works for any word in any language, on this computer only. */

export const SIZE = 96
/** What speech sounds like on average. Only what differs from it says which word it was. */
const MEAN = [-7.9, 18.5, 3.3, 0.8, 9.2, 22.2, 7.4, -6.4, 3.3, 14.6, -16.8, -3.4, 5.8, -3.9, -2.4, 2.7, 2.5, -4, 3.5, -10.4, 2.3, 17.9, -11.9, 0.9, -7.6, 11.1, -21, 1, 8.2, 1, -16.4, 12.7, -25.1, -3.3, -10.7, 5.9, 28.7, 22.4, -1.6, 29.1, -5.9, 3.4, 46.1, -17.5, -10.3, -9, -11.6, 5.6, 11.4, 0.6, -14, 7.7, 9.5, -4.5, -13.5, -16.7, -7.8, 24.5, -18.3, -1.7, 5.9, 6.4, 4.4, -3.6, 23.1, 17.6, 1.2, -9.2, -5.2, -3.3, -0.8, 16.9, 6.6, -8.8, 20.7, 1.7, -4.6, -4.8, -21.3, -34.3, 6.9, 14.7, 16.4, -7.1, 10.5, 1.9, 4.3, -8.5, -0.4, 31, 3, 17.8, 22.5, -23.7, 4.4, 20]

/** How different two recordings of one word may be while it is taught. */
export const ALIKE = 0.36

export function direction(embedding: Float32Array): Float32Array {
  const v = embedding.map((x, i) => x - MEAN[i]!)
  const length = Math.hypot(...v) || 1
  return v.map((x) => x / length)
}
const apart = (a: Float32Array, b: Float32Array) => { let dot = 0; for (let i = 0; i < SIZE; i++) dot += a[i]! * b[i]!; return 1 - dot }

/** A recording is kept as these directions only. The voice itself cannot be played back from them. */
export function pack(steps: Float32Array[]): string {
  let text = ''
  for (const step of steps) for (const x of step) text += String.fromCharCode(Math.max(-127, Math.min(127, Math.round(x * 300))) + 128)
  return btoa(text)
}
export function unpack(text: string): Float32Array[] {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
  return Array.from({ length: Math.floor(bytes.length / SIZE) }, (_, i) => {
    const v = Float32Array.from(bytes.subarray(i * SIZE, (i + 1) * SIZE), (b) => b - 128)
    const length = Math.hypot(...v) || 1
    return v.map((x) => x / length)
  })
}

/** Compares a stream of sound with one recording, faster or slower speech included. */
class Matcher {
  private cost: Float64Array
  private steps: Float64Array
  constructor(private readonly word: Float32Array[]) { this.cost = new Float64Array(word.length).fill(Infinity); this.steps = new Float64Array(word.length).fill(1) }
  /** How far the sound that ends now is from the whole word: 0 is identical. */
  feed(sound: Float32Array): number {
    const { word, cost, steps } = this
    let lastCost = Infinity
    let lastSteps = 1
    for (let j = 0; j < word.length; j++) {
      const here = apart(sound, word[j]!)
      const oldCost = cost[j]!
      const oldSteps = steps[j]!
      let from = 0
      let count = 0
      if (j > 0) {
        from = Infinity
        // Went on in the word, stayed in it, or skipped over a part. The best average so far wins.
        for (const [c, n] of [[lastCost, lastSteps], [oldCost, oldSteps], [cost[j - 1]!, steps[j - 1]!]] as const) if (c / n < from / (count || 1)) { from = c; count = n }
      }
      lastCost = oldCost
      lastSteps = oldSteps
      cost[j] = from + here
      steps[j] = count + 1
    }
    // Far fewer steps than the word has means that most of it was skipped.
    const n = steps[word.length - 1]!
    return n < word.length * 0.7 || n > word.length * 2 ? 1 : cost[word.length - 1]! / n
  }
}

export function difference(a: string, b: string): number {
  const one = (x: string, y: string) => { const m = new Matcher(unpack(x)); let best = 1; for (const s of unpack(y)) best = Math.min(best, m.feed(s)); return best }
  return Math.min(one(a, b), one(b, a))
}

export interface TaughtWord { name: string; samples: string[] }

/** Listens for all taught words at once. */
export class WordSpotter {
  private words: { limit: number; matchers: Matcher[] }[] = []
  constructor(private readonly taught: TaughtWord[] = [], private readonly sensitivity = 0.5) { this.reset() }
  reset(): void {
    this.words = this.taught.map(({ samples }) => {
      // Somebody who says the word a little differently each time needs more room.
      let spread = 0
      samples.forEach((a, i) => samples.slice(i + 1).forEach((b) => { spread = Math.max(spread, difference(a, b)) }))
      return { limit: Math.min(0.36, 0.15 + 0.16 * this.sensitivity + 0.3 * Math.max(0, spread - 0.12)), matchers: samples.map((s) => new Matcher(unpack(s))) }
    })
  }
  get size(): number { return this.words.length }
  /** The best match right now: above 0 is a hit. */
  feed(embedding: Float32Array): number {
    const sound = direction(embedding)
    let best = -1
    for (const { limit, matchers } of this.words) for (const m of matchers) best = Math.max(best, limit - m.feed(sound))
    return best
  }
}

const FRAME_MS = 32
const STEP_MS = 80

/** Cuts one spoken word out of the sound, while it is being taught. */
export class WordLearner {
  private readonly steps: Float32Array[] = []
  private time = 0
  private start = -1
  private last = -1
  /** The word once it has been said, 'short' if it was too short or too long, 'timeout' if nobody spoke, or null while waiting. */
  feed(probability: number, fresh: Float32Array[]): string | null {
    this.time += FRAME_MS
    for (const e of fresh) this.steps.push(direction(e))
    if (probability > 0.5) { if (this.start < 0) this.start = this.time; this.last = this.time }
    if (this.start < 0) return this.time > 7000 ? 'timeout' : null
    if (this.time - this.last < 480 && this.time - this.start < 4000) return null
    const length = this.last - this.start
    // One syllable would be heard in ordinary talk all the time.
    if (length < 280 || length > 2600) { this.start = -1; return 'short' }
    const from = Math.max(0, Math.round(this.start / STEP_MS) + 1)
    return pack(this.steps.slice(from, Math.round(this.last / STEP_MS) + 3))
  }
}
