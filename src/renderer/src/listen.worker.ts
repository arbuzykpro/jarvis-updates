import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import vadUrl from '../../../node_modules/@ricky0123/vad-web/dist/silero_vad_v6.onnx?url'
import embeddingUrl from '../../../node_modules/openwakeword-wasm-browser/models/embedding_model.onnx?url'
import wakeUrl from '../../../node_modules/openwakeword-wasm-browser/models/hey_jarvis_v0.1.onnx?url'
import melUrl from '../../../node_modules/openwakeword-wasm-browser/models/melspectrogram.onnx?url'
import { VoiceDetector, WakeDetector } from './detectors'
import { encodeWav, Segmenter, type SegmentEvent } from './segmenter'

export type MicMode = 'off' | 'wake' | 'listen' | 'barge'
export type ToWorker = { type: 'port'; port: MessagePort } | { type: 'mode'; mode: MicMode; sensitivity: number } | { type: 'finish' }
export type FromWorker =
  | { type: 'level'; level: number } | { type: 'speech' } | { type: 'barge' } | { type: 'timeout' }
  | { type: 'utterance'; wav: ArrayBuffer } | { type: 'wake' } | { type: 'failed'; message: string }

ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href }

const post = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer })
const load = async (url: string) =>
  ort.InferenceSession.create(new Uint8Array(await (await fetch(url)).arrayBuffer()), { executionProviders: ['wasm'], logSeverityLevel: 3 })

const segmenter = new Segmenter()
let mode: MicMode = 'off'
let threshold = 0.5
let voice: VoiceDetector | null = null
let wake: WakeDetector | null = null
let cooldown = 0

const ready = load(vadUrl).then((s) => { voice = new VoiceDetector(s) })
ready.catch((e: unknown) => post({ type: 'failed', message: String(e) }))
let wakeLoading: Promise<void> | null = null
const loadWake = () => (wakeLoading ??= Promise.all([load(melUrl), load(embeddingUrl), load(wakeUrl)])
  .then(([a, b, c]) => { wake = new WakeDetector(a!, b!, c!) })
  .catch((e: unknown) => { wakeLoading = null; post({ type: 'failed', message: String(e) }) }))

const queue: Float32Array[] = []
let working = false

async function drain(): Promise<void> {
  if (working) return
  working = true
  try {
    await ready
    for (let frame = queue.shift(); frame; frame = queue.shift()) await handle(frame)
  } catch (e) {
    post({ type: 'failed', message: String(e) })
  } finally {
    working = false
  }
}

async function handle(frame: Float32Array): Promise<void> {
  if (mode === 'off') return
  if (mode === 'wake') {
    const score = wake ? await wake.feed(frame) : 0
    if (cooldown > 0) cooldown--
    else if (score > threshold && mode === 'wake') { cooldown = 40; wake?.reset(); post({ type: 'wake' }) }
    return
  }
  const rms = Math.sqrt(frame.reduce((n, s) => n + s * s, 0) / frame.length)
  const probability = await voice!.feed(frame)
  if (mode === 'listen') post({ type: 'level', level: rms })
  report(segmenter.feed(frame, probability, rms))
}

function report(event: SegmentEvent | null): void {
  if (!event) return
  if (event.type === 'barge') mode = 'listen'
  if (event.type === 'utterance') {
    mode = 'off'
    const wav = encodeWav(event.samples)
    post({ type: 'utterance', wav }, [wav])
    return
  }
  if (event.type === 'timeout') mode = 'off'
  post({ type: event.type })
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'port') {
    data.port.onmessage = ({ data: frame }: MessageEvent<Float32Array>) => {
      if (mode === 'off') return
      queue.push(frame)
      if (queue.length > 150) queue.splice(0, queue.length - 150)
      void drain()
    }
  } else if (data.type === 'finish') {
    if (mode === 'listen') report(segmenter.finish())
  } else {
    if (data.mode !== mode) { queue.length = 0; voice?.reset(); wake?.reset() }
    mode = data.mode
    // Sensitivity 0..1 maps to a score threshold of 0.9..0.1.
    threshold = 0.9 - data.sensitivity * 0.8
    segmenter.setMode(mode === 'listen' || mode === 'barge' ? mode : 'off')
    if (mode === 'wake') void loadWake()
  }
}
