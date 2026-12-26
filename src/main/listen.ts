import models from '../../config/models.json'
import { SERVICE_NAMES, type AiName, type VoiceName } from '../shared/types'
import { AppError } from './errors'
import { readWithin, request } from './http'
import type { KeyStore } from './keys'
import { baseUrl, health } from './services'

export type Listener = Exclude<AiName | VoiceName, 'claude'>
type Wav = Uint8Array<ArrayBuffer>

const upload = async (service: Listener, url: string, headers: Record<string, string>, fields: Record<string, string | Blob>, signal: AbortSignal): Promise<Transcript> => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) {
    if (typeof value === 'string') form.append(name, value)
    else form.append(name, value, 'speech.wav')
  }
  const response = await request(url, { method: 'POST', headers, body: form }, { service: SERVICE_NAMES[service], timeoutMs: 20_000, retries: 1, signal })
  return await readWithin(response.json(), 10_000, SERVICE_NAMES[service]) as Transcript
}
const sound = (wav: Wav) => new Blob([wav], { type: 'audio/wav' })

const TRANSCRIBE: Record<Listener, (key: string, wav: Wav, signal: AbortSignal) => Promise<string>> = {
  groq: async (key, wav, signal) => cleanTranscript(await upload('groq', `${baseUrl('groq')}/audio/transcriptions`, { Authorization: `Bearer ${key}` }, { file: sound(wav), model: models.listen.groq, response_format: 'verbose_json', temperature: '0' }, signal)),
  openai: async (key, wav, signal) => cleanTranscript(await upload('openai', `${baseUrl('openai')}/audio/transcriptions`, { Authorization: `Bearer ${key}` }, { file: sound(wav), model: models.listen.openai }, signal)),
  elevenlabs: async (key, wav, signal) => cleanTranscript(await upload('elevenlabs', `${baseUrl('elevenlabs')}/v1/speech-to-text`, { 'xi-api-key': key }, { file: sound(wav), model_id: models.listen.elevenlabs, tag_audio_events: 'false' }, signal)),
  fish: async (key, wav, signal) => cleanTranscript(await upload('fish', `${baseUrl('fish')}/v1/asr`, { Authorization: `Bearer ${key}`, model: models.listen.fish }, { audio: sound(wav), tag_audio_events: 'false', diarize: 'false' }, signal)),
  gemini: async (key, wav, signal) => {
    const response = await request(`${baseUrl('gemini')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: models.listen.gemini,
        reasoning_effort: 'low',
        messages: [{ role: 'user', content: [
          { type: 'text', text: 'Write down exactly what is said in this recording, in its own language. Reply with the words only and do not answer them. If nobody speaks, reply with [silence].' },
          { type: 'input_audio', input_audio: { data: Buffer.from(wav).toString('base64'), format: 'wav' } }
        ] }]
      })
    }, { service: 'Gemini', timeoutMs: 20_000, retries: 1, signal })
    const body = await readWithin(response.json(), 10_000, 'Gemini') as { choices?: { message?: { content?: string } }[] }
    return cleanTranscript({ text: body.choices?.[0]?.message?.content ?? '' })
  }
}

/** Every service with a saved key that can turn speech into text, best choice first. Claude can't listen, so another one does. */
export function listeners(ai: AiName, voice: VoiceName, keys: Pick<KeyStore, 'has'>): Listener[] {
  const order = [ai, 'groq', voice, 'openai', 'gemini', 'elevenlabs', 'fish'].filter((s, i, all): s is Listener => s !== 'claude' && all.indexOf(s) === i)
  const usable = order.filter((s) => keys.has(s))
  // A service whose key was declined moves to the back instead of costing time on every sentence.
  return usable.toSorted((a, b) => Number(health.has(SERVICE_NAMES[a])) - Number(health.has(SERVICE_NAMES[b])))
}

export async function transcribe(ai: AiName, voice: VoiceName, keys: Pick<KeyStore, 'has' | 'get'>, wav: Wav, signal: AbortSignal): Promise<string> {
  const available = listeners(ai, voice, keys)
  if (!available.length) throw new AppError('missing-key', ai === 'claude' ? 'Claude' : SERVICE_NAMES[ai], ai === 'claude' ? 'Claude cannot hear, so I need a voice key or a Groq, Gemini or OpenAI key. It is' : `the ${SERVICE_NAMES[ai]} key is`)
  let failure: unknown
  for (const service of available) {
    try { return await TRANSCRIBE[service](keys.get(service)!, wav, signal) } catch (error) {
      if (signal.aborted) throw error
      failure ??= error
      console.warn('[listening]', service, error instanceof AppError ? error.kind : 'failed')
    }
  }
  throw failure
}

export interface Transcript { text?: string; segments?: { text: string; no_speech_prob?: number; avg_logprob?: number }[] }

/** Whisper invents these from silence and background noise. */
const PHANTOMS = /^(thank you|thanks|thanks for watching|thank you for watching|please subscribe|subtitles by.*|you|bye|\.+|\[.*\]|\(.*\)|♪.*)[.!]*$/i

export function cleanTranscript(t: Transcript): string {
  const segments = t.segments ?? []
  const heard = segments.filter((s) => !((s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.5))
  const text = (segments.length ? heard.map((s) => s.text).join('') : (t.text ?? '')).replace(/<\|[^|]*\|>/g, ' ').replace(/\s+/g, ' ').trim()
  if (!/[\p{L}\p{N}]/u.test(text) || /^[[(][^\])]*[\])]$/.test(text)) return ''
  const doubtful = segments.some((s) => (s.no_speech_prob ?? 0) > 0.25 || (s.avg_logprob ?? 0) < -0.8)
  return doubtful && PHANTOMS.test(text) ? '' : text
}
