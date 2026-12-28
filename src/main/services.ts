import models from '../../config/models.json'
import type { AiName, ErrorKind, ServiceName, OnlineVoice } from '../shared/types'

/** Lets the automated tests point every service at one local fake server. index.ts removes this in the packaged app. */
export const baseUrl = (service: AiName | OnlineVoice): string => {
  const test = process.env.JARVIS_TEST_API_URL
  if (test) return `${test}/${service}`
  return service === 'elevenlabs' || service === 'fish' ? models.voice[service].baseUrl : models.chat[service].baseUrl
}

/** The last problem with a key that only the user can solve, so the interface can show it. */
export const health = new Map<ServiceName, ErrorKind>()
export function report(service: ServiceName, failure: ErrorKind | null): void {
  if (failure === null) health.delete(service)
  else if (failure === 'auth' || failure === 'credit') health.set(service, failure)
}
