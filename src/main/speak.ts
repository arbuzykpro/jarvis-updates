import models from '../../config/models.json'
import { SERVICE_NAMES, type KeyName, type OnlineVoice } from '../shared/types'
import { AppError } from './errors'
import { readWithin, request } from './http'
import { baseUrl } from './services'

/** Which saved value holds the voice ID of each service. */
export const VOICE_ID = { elevenlabs: 'elevenlabsVoice', fish: 'fishModel' } as const satisfies Record<OnlineVoice, KeyName>

export async function synthesize(voice: OnlineVoice, key: string, voiceId: string, text: string, signal: AbortSignal): Promise<Uint8Array> {
  const service = SERVICE_NAMES[voice]
  const options = { service, timeoutMs: 20_000, signal }
  const { elevenlabs, fish } = models.voice
  const response = voice === 'fish'
    ? await request(`${baseUrl('fish')}/v1/tts`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', model: fish.model },
        body: JSON.stringify({ text, reference_id: voiceId, format: fish.format, latency: fish.latency })
      }, options)
    : await request(`${baseUrl('elevenlabs')}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${elevenlabs.format}`, {
        method: 'POST',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, model_id: elevenlabs.model })
      }, options)
  return new Uint8Array(await readWithin(response.arrayBuffer(), 30_000, service))
}

export async function checkVoiceKey(voice: OnlineVoice, key: string): Promise<string> {
  const options = { service: SERVICE_NAMES[voice], timeoutMs: 10_000, retries: 1 }
  if (voice === 'fish') await request(`${baseUrl('fish')}/apikey/self`, { headers: { Authorization: `Bearer ${key}` } }, options)
  else {
    try { await request(`${baseUrl('elevenlabs')}/v1/user`, { headers: { 'xi-api-key': key } }, options) } catch (error) {
      // A key limited to speech may not read the account. That still proves the key is genuine.
      if (!(error instanceof AppError && error.detail === 'missing_permissions')) throw error
    }
  }
  return 'Working'
}

export async function checkVoiceId(voice: OnlineVoice, key: string, voiceId: string): Promise<string> {
  const options = { service: SERVICE_NAMES[voice], timeoutMs: 10_000, retries: 1 }
  const id = encodeURIComponent(voiceId)
  try {
    const response = voice === 'fish'
      ? await request(`${baseUrl('fish')}/model/${id}`, { headers: { Authorization: `Bearer ${key}` } }, options)
      : await request(`${baseUrl('elevenlabs')}/v1/voices/${id}`, { headers: { 'xi-api-key': key } }, options)
    const body = (await readWithin(response.json(), 10_000, options.service)) as { title?: string; name?: string }
    return `Found: ${body.title ?? body.name ?? 'voice'}`
  } catch (error) {
    if (error instanceof AppError && error.detail === 'missing_permissions') return 'Saved. This key may not look voices up, so I could not check it.'
    if (error instanceof AppError && (error.kind === 'unknown' || error.kind === 'voice')) throw new AppError('voice', options.service)
    throw error
  }
}
