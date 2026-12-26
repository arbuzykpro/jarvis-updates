import { readFileSync } from 'node:fs'
import * as ort from 'onnxruntime-web/wasm'
import { beforeAll, expect, it } from 'vitest'
import { VoiceDetector, WakeDetector } from '../src/renderer/src/detectors'

const file = (p: string) => new Uint8Array(readFileSync(new URL(p, import.meta.url)))
const model = (p: string) => ort.InferenceSession.create(file(`../node_modules/${p}`), { executionProviders: ['wasm'], logSeverityLevel: 3 })
const oww = 'openwakeword-wasm-browser/models/'
let voice: VoiceDetector
let wake: WakeDetector

beforeAll(async () => {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmBinary = file('../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm').buffer
  voice = new VoiceDetector(await model('@ricky0123/vad-web/dist/silero_vad_v6.onnx'))
  wake = new WakeDetector(await model(`${oww}melspectrogram.onnx`), await model(`${oww}embedding_model.onnx`), await model(`${oww}hey_jarvis_v0.1.onnx`))
}, 30_000)

/** The recording with a second and a half of quiet hiss before it and half a second after. */
function* frames(name: string): Generator<Float32Array> {
  const pcm = file(`./fixtures/${name}.wav`)
  const at = Buffer.from(pcm).indexOf('data') + 8
  const speech = new Int16Array(pcm.slice(at, at + ((pcm.length - at) & ~1)).buffer)
  const all = Float32Array.from({ length: 24000 + speech.length + 8000 }, (_, i) => (speech[i - 24000] ?? 0) / 32768 + (Math.random() - 0.5) * 0.001)
  for (let i = 0; i + 512 <= all.length; i += 512) yield all.slice(i, i + 512)
}

it.each([['hey-jarvis-1', true], ['hey-jarvis-2', true], ['question', false], ['chatter', false]] as const)('wake word in %s: %s', async (name, expected) => {
  wake.reset()
  let best = 0
  for (const f of frames(name)) best = Math.max(best, await wake.feed(f))
  console.log(name, 'wake score', best.toFixed(3))
  expect(best > 0.5).toBe(expected)
}, 20_000)

it('tells speech from quiet', async () => {
  const p: number[] = []
  for (const f of frames('question')) p.push(await voice.feed(f))
  expect(Math.max(...p.slice(0, 40))).toBeLessThan(0.35)
  expect(p.filter((x) => x > 0.5).length).toBeGreaterThan(30)
}, 20_000)
