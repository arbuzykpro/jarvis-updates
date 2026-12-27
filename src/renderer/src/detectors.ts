import * as ort from 'onnxruntime-web/wasm'

type Session = ort.InferenceSession

/** Silero voice activity detection: the chance that a 32 ms frame contains speech. */
export class VoiceDetector {
  private state = new Float32Array(2 * 128)
  private context = new Float32Array(64)
  constructor(private readonly session: Session) {}
  reset(): void { this.state.fill(0); this.context.fill(0) }
  async feed(frame: Float32Array): Promise<number> {
    const input = new Float32Array(64 + frame.length)
    input.set(this.context)
    input.set(frame, 64)
    this.context = input.slice(-64)
    const out = await this.session.run({
      input: new ort.Tensor('float32', input, [1, input.length]),
      state: new ort.Tensor('float32', this.state, [2, 1, 128]),
      sr: new ort.Tensor('int64', [16000n], [])
    })
    this.state = Float32Array.from(out.stateN!.data as Float32Array)
    return (out.output!.data as Float32Array)[0]!
  }
}

const STEP = 1280
const MEL = 32
const WINDOW = 76
const EMBEDDING = 96
const HISTORY = 16

/** The openWakeWord pipeline (melspectrogram, embedding, classifier), run entirely on this computer. */
export class WakeDetector {
  private pending: number[] = []
  private audio = new Float32Array(STEP + 480)
  private mel = new Float32Array(WINDOW * MEL).fill(1)
  private features = new Float32Array(HISTORY * EMBEDDING)
  private steps = 0
  /** Off when only taught words count. */
  heyJarvis = true
  /** Everything heard in the last call, for words the user has taught. */
  heard: Float32Array[] = []
  constructor(private readonly melModel: Session, private readonly embeddingModel: Session, private readonly wakeModel: Session) {}
  reset(): void {
    this.pending = []
    this.audio.fill(0)
    this.mel.fill(1)
    this.features.fill(0)
    this.steps = 0
  }
  /** Returns the highest score for the samples given, or 0 when there is not enough audio yet. */
  async feed(samples: Float32Array): Promise<number> {
    for (const s of samples) this.pending.push(s * 32767)
    let score = 0
    this.heard = []
    while (this.pending.length >= STEP) score = Math.max(score, await this.step(this.pending.splice(0, STEP)))
    return score
  }
  private async step(chunk: number[]): Promise<number> {
    this.audio.copyWithin(0, STEP)
    this.audio.set(chunk, 480)
    const melOut = await one(this.melModel, this.audio, [1, this.audio.length])
    const fresh = melOut.map((v) => v / 10 + 2)
    this.mel.copyWithin(0, fresh.length)
    this.mel.set(fresh, this.mel.length - fresh.length)
    const embedding = await one(this.embeddingModel, this.mel, [1, WINDOW, MEL, 1])
    this.features.copyWithin(0, EMBEDDING)
    this.features.set(embedding, this.features.length - EMBEDDING)
    // Until the history is filled with real audio, the score means nothing.
    this.heard.push(embedding)
    if (++this.steps < HISTORY || !this.heyJarvis) return 0
    return (await one(this.wakeModel, this.features, [1, HISTORY, EMBEDDING]))[0]!
  }
}

async function one(session: Session, data: Float32Array, dims: number[]): Promise<Float32Array> {
  const out = await session.run({ [session.inputNames[0]!]: new ort.Tensor('float32', data, dims) })
  return out[session.outputNames[0]!]!.data as Float32Array
}
