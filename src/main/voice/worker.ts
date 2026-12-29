import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as ort from 'onnxruntime-web'
import { phonemize } from 'phonemizer'
import { portions, pronounce } from './pronounce'
import { letters, pieces, writtenUkrainian } from './ukrainian'
import vocabulary from './sounds.json'

// Runs as a process of its own, so that making speech never holds up JARVIS.
export interface VoiceJob { id: number; text: string; mix: Record<string, number>; speed: number }
export type VoiceReply = { id: number; wav: Uint8Array } | { id: number; error: string } | { ready: true } | { failed: string }
interface Port { postMessage(message: VoiceReply): void; on(event: 'message', listener: (e: { data: VoiceJob }) => void): void }

const [dir, engine, threads, language] = process.argv.slice(2) as [string, string, string, string?]
const RATE = language === 'uk' ? 22_050 : 24_000
const port = (process as unknown as { parentPort: Port }).parentPort

/** The speaker of the Ukrainian model whom JARVIS uses. */
const MYKYTA = 1n

function wav(parts: Float32Array[]): Uint8Array {
  const length = parts.reduce((n, p) => n + p.length, 0)
  const b = Buffer.alloc(44 + length * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(length * 2, 40)
  // The model speaks softly, so it is lifted to the level of the other voices, without clipping.
  let peak = 0, power = 0
  for (const p of parts) for (const x of p) { peak = Math.max(peak, Math.abs(x)); power += x * x }
  const gain = Math.min(0.95 / (peak || 1), 0.11 / (Math.sqrt(power / (length || 1)) || 1))
  let at = 44
  for (const p of parts) for (const x of p) { b.writeInt16LE(Math.round(x * gain * 32_767), at); at += 2 }
  return new Uint8Array(b)
}

async function start(): Promise<(job: VoiceJob) => Promise<Uint8Array>> {
  ort.env.logLevel = 'error'
  ort.env.wasm.numThreads = Number(threads)
  ort.env.wasm.wasmPaths = { mjs: pathToFileURL(join(engine, 'ort-wasm-simd-threaded.mjs')).href, wasm: pathToFileURL(join(engine, 'ort-wasm-simd-threaded.wasm')).href }
  ort.env.wasm.wasmBinary = readFileSync(join(engine, 'ort-wasm-simd-threaded.wasm'))
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(join(dir, 'model.onnx'))), { executionProviders: ['wasm'] })
  if (language === 'uk') return async ({ text, speed }) => {
    const parts: Float32Array[] = []
    for (const piece of pieces(writtenUkrainian(text))) {
      const ids = letters(piece)
      const result = await session.run({ input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]), input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids.length)), [1]), scales: new ort.Tensor('float32', Float32Array.of(0.667, 1 / speed, 0.8), [3]), sid: new ort.Tensor('int64', BigInt64Array.of(MYKYTA), [1]) })
      if (parts.length) parts.push(new Float32Array(RATE * 0.2))
      parts.push(result.output!.data as Float32Array)
    }
    return wav(parts)
  }
  const voices = new Map<string, Float32Array>()
  const voice = (name: string) => {
    let v = voices.get(name)
    if (!v) { const b = readFileSync(join(dir, `${name}.bin`)); v = new Float32Array(new Uint8Array(b).buffer); voices.set(name, v) }
    return v
  }
  const ids = vocabulary as Record<string, number>
  return async ({ text, mix, speed }) => {
    const parts: Float32Array[] = []
    for (const part of portions(await pronounce(text, (piece) => phonemize(piece, 'en')))) {
      const inner = [...part].flatMap((c) => ids[c] ?? [])
      if (!inner.length) continue
      const at = 256 * Math.min(inner.length, 509)
      const style = new Float32Array(256)
      for (const [name, weight] of Object.entries(mix)) { const v = voice(name); for (let i = 0; i < 256; i++) style[i]! += v[at + i]! * weight }
      const tokens = [0, ...inner, 0]
      const result = await session.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length]), style: new ort.Tensor('float32', style, [1, 256]), speed: new ort.Tensor('float32', Float32Array.of(speed), [1]) })
      parts.push(result.waveform!.data as Float32Array)
    }
    return wav(parts)
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)
start().then((speak) => {
  port.on('message', ({ data }) => void speak(data).then((bytes) => port.postMessage({ id: data.id, wav: bytes }), (error) => port.postMessage({ id: data.id, error: message(error) })))
  port.postMessage({ ready: true })
}, (error) => port.postMessage({ failed: message(error) }))
