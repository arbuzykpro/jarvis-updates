import models from '../../config/models.json'
import { ACCENTS, type AccentName } from '../shared/accent'
import { SERVICE_NAMES, type AiName, type Settings, type SpeechLanguage, type VoiceName } from '../shared/types'
import { inTurn } from './chat'
import { AppError } from './errors'
import { readWithin, request } from './http'
import type { KeyStore } from './keys'
import { baseUrl, health } from './services'

export type Listener = Exclude<AiName | VoiceName, 'claude' | 'nvidia' | 'openrouter' | 'jarvis'>
type Wav = Uint8Array<ArrayBuffer>
/** What helps the service to understand the user: the language, and names he may say. */
export interface Hints { language: SpeechLanguage; names: string[]; accent?: AccentName }
/** Words the user had to correct before go first, because they are the ones that are misheard. */
export const speechHints = ({ speechLanguage, accent, corrections }: Settings, names: string[]): Hints =>
  ({ language: speechLanguage, accent, names: [...new Set([...corrections.map((c) => c.meant).toReversed().slice(0, 25), ...names])] })

/** Whisper reads at most 224 tokens, so only the first names fit. */
export function whisperPrompt({ language, names }: Hints): string {
  // An English sentence would push the service towards English, so others get only names.
  const start = language === 'en' ? 'Commands to JARVIS, a computer assistant: open Steam, close Discord, set a timer for ten minutes, volume thirty. Names: JARVIS' : 'JARVIS'
  let prompt = start
  for (const name of names) {
    if (Buffer.byteLength(`${prompt}, ${name}`) > 550) break
    prompt += `, ${name}`
  }
  return language === 'en' || names.length ? `${prompt}.` : ''
}

const upload = async (service: Listener, url: string, headers: Record<string, string>, fields: Record<string, string | Blob | string[]>, signal: AbortSignal): Promise<Transcript> => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) {
    if (Array.isArray(value)) for (const one of value) form.append(name, one)
    else if (typeof value === 'string') { if (value) form.append(name, value) }
    else form.append(name, value, 'speech.wav')
  }
  const response = await request(url, { method: 'POST', headers, body: form }, { service: SERVICE_NAMES[service], timeoutMs: 20_000, retries: 1, signal, handOver: service === 'groq' })
  return await readWithin(response.json(), 10_000, SERVICE_NAMES[service]) as Transcript
}
const sound = (wav: Wav) => new Blob([wav], { type: 'audio/wav' })

const code = ({ language }: Hints): string => language === 'auto' ? '' : language
const context = ({ language, names, accent = 'none' }: Hints): string =>
  (language === 'auto' ? '' : ` The speaker uses ${new Intl.DisplayNames(['en'], { type: 'language' }).of(language)}.`) +
  (accent === 'none' ? '' : ` The accent is ${accent === 'other' ? 'strong and foreign' : ACCENTS[accent].name}, so expect these mix-ups: ${ACCENTS[accent].mixes}. Write the words that are meant.`) +
  ` It is probably a command for a computer assistant called JARVIS.${names.length ? ` Only if they are said, these names are spelled: ${names.slice(0, 60).join(', ')}.` : ''}`

const TRANSCRIBE: Record<Listener, (key: string, wav: Wav, signal: AbortSignal, hints: Hints) => Promise<string>> = {
  groq: async (key, wav, signal, hints) => {
    const prompt = whisperPrompt(hints)
    return cleanTranscript(await inTurn('Groq', [models.listen.groq, models.listen.groqOther], signal, (model) => upload('groq', `${baseUrl('groq')}/audio/transcriptions`, { Authorization: `Bearer ${key}` }, { file: sound(wav), model, response_format: 'verbose_json', temperature: '0', language: code(hints), prompt }, signal), 8), prompt)
  },
  openai: async (key, wav, signal, hints) => cleanTranscript(await upload('openai', `${baseUrl('openai')}/audio/transcriptions`, { Authorization: `Bearer ${key}` }, { file: sound(wav), model: models.listen.openai, 'languages[]': code(hints), 'keywords[]': ['JARVIS', ...hints.names.slice(0, 60)] }, signal)),
  // Names are not sent here, because this service charges extra for them.
  elevenlabs: async (key, wav, signal, hints) => cleanTranscript(await upload('elevenlabs', `${baseUrl('elevenlabs')}/v1/speech-to-text`, { 'xi-api-key': key }, { file: sound(wav), model_id: models.listen.elevenlabs, language_code: code(hints), tag_audio_events: 'false' }, signal)),
  fish: async (key, wav, signal, hints) => cleanTranscript(await upload('fish', `${baseUrl('fish')}/v1/asr`, { Authorization: `Bearer ${key}`, model: models.listen.fish }, { audio: sound(wav), tag_audio_events: 'false', diarize: 'false', language: code(hints), keyterms: ['JARVIS', ...hints.names.slice(0, 60)] }, signal)),
  gemini: async (key, wav, signal, hints) => {
    const response = await request(`${baseUrl('gemini')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: models.listen.gemini,
        reasoning_effort: 'low',
        messages: [{ role: 'user', content: [
          { type: 'text', text: 'Write down exactly what is said in this recording, in its own language. Reply with the words only and do not answer them. If nobody speaks, reply with [silence].' + context(hints) },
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
  const order = [ai, 'groq', voice, 'openai', 'gemini', 'elevenlabs', 'fish'].filter((s, i, all): s is Listener => s !== 'claude' && s !== 'nvidia' && s !== 'openrouter' && s !== 'jarvis' && all.indexOf(s) === i)
  const usable = order.filter((s) => keys.has(s))
  // A service whose key was declined moves to the back instead of costing time on every sentence.
  return usable.toSorted((a, b) => Number(health.has(SERVICE_NAMES[a])) - Number(health.has(SERVICE_NAMES[b])))
}

export async function transcribe(ai: AiName, voice: VoiceName, keys: Pick<KeyStore, 'has' | 'get'>, wav: Wav, signal: AbortSignal, hints: Hints = { language: 'auto', names: [] }): Promise<string> {
  const available = listeners(ai, voice, keys)
  if (!available.length) throw new AppError('missing-key', ai === 'claude' ? 'Claude' : SERVICE_NAMES[ai], ai === 'claude' ? 'Claude cannot hear, so I need a voice key or a Groq, Gemini or OpenAI key. It is' : `the ${SERVICE_NAMES[ai]} key is`)
  let failure: unknown
  for (const service of available) {
    const listen = (h: Hints) => TRANSCRIBE[service](keys.get(service)!, wav, signal, h)
    try {
      return await listen(hints).catch((error: unknown) => {
        // A service that objects to the request itself gets it once more without the names.
        if (signal.aborted || !hints.names.length || !(error instanceof AppError) || error.kind !== 'unknown') throw error
        return listen({ ...hints, names: [] })
      })
    } catch (error) {
      if (signal.aborted) throw error
      failure ??= error
      console.warn('[listening]', service, error instanceof AppError ? error.kind : 'failed')
    }
  }
  throw failure
}

export interface Transcript { text?: string; segments?: { text: string; no_speech_prob?: number; avg_logprob?: number }[] }

/** Whisper invents these from silence and background noise. */
const PHANTOMS = /^(thank you|thanks|thanks for watching|thank you for watching|please subscribe|subtitles by.*|дякую за перегляд|дякую|спасибо за просмотр|спасибо|продолжение следует|субтитры .*|субтитри .*|you|bye|\.+|\[.*\]|\(.*\)|♪.*)[.!]*$/i

/** `prompt` is what the service was told beforehand, which it may repeat when nobody speaks. */
export function cleanTranscript(t: Transcript, prompt = ''): string {
  const segments = t.segments ?? []
  const heard = segments.filter((s) => !((s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.5))
  const text = (segments.length ? heard.map((s) => s.text).join('') : (t.text ?? '')).replace(/<\|[^|]*\|>/g, ' ').replace(/\s+/g, ' ').trim()
  if (!/[\p{L}\p{N}]/u.test(text) || /^[[(][^\])]*[\])]$/.test(text)) return ''
  const doubtful = segments.some((s) => (s.no_speech_prob ?? 0) > 0.25 || (s.avg_logprob ?? 0) < -0.8)
  if (doubtful && text.includes(',') && prompt.toLowerCase().includes(text.toLowerCase().replace(/[.,\s]+$/, ''))) return ''
  return doubtful && PHANTOMS.test(text) ? '' : text
}
