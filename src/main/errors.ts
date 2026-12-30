import type { ErrorKind, ServiceName } from '../shared/types'

export class AppError extends Error {
  constructor(readonly kind: ErrorKind, readonly service: ServiceName, readonly detail = '', readonly retryAfter = 0) {
    super(`${service}: ${kind}${detail ? ` (${detail})` : ''}`)
  }
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Turns a failure into one short line in JARVIS's manner. */
export function spokenError(error: unknown, address: string): { kind: ErrorKind; message: string } {
  const you = address
  if (!(error instanceof AppError)) return { kind: 'unknown', message: `Something went wrong on my side, ${you}. Please try that again.` }
  const s = error.service
  if (/data policy/i.test(error.detail)) return { kind: error.kind, message: `${s} needs your permission for its free models, ${you}. Allow them under Privacy in your ${s} account.` }
  const text: Record<ErrorKind, string> = {
    offline: `I can't reach the network, ${you}. Please check the connection and try again.`,
    auth: `${s} has declined the key, ${you}. It needs correcting in Settings.`,
    rate: `${s} is asking us to slow down, ${you}. ${error.retryAfter > 0 ? `Try again in about ${waitText(error.retryAfter)}.` : 'Give it a minute, then try again.'}`,
    credit: `The ${s} account is out of credit, ${you}. It needs topping up.`,
    timeout: `${s} is taking too long to answer, ${you}. Shall we try once more?`,
    server: `${s} is having difficulties at the moment, ${you}. It should be worth another try shortly.`,
    voice: `${s} does not recognise that voice ID, ${you}. It needs correcting in Settings.`,
    microphone: `I can't hear the microphone, ${you}. Please check that it is connected and permitted.`,
    'missing-key': `${capital(error.detail)} not set yet, ${you}. You can add it in Settings.`,
    unknown: `${s} would not accept that request, ${you}. Please try putting it another way.`
  }
  return { kind: error.kind, message: text[error.kind] }
}

function waitText(seconds: number): string {
  if (seconds < 90) return `${Math.ceil(seconds)} seconds`
  if (seconds < 5400) return `${Math.ceil(seconds / 60)} minutes`
  return `${Math.ceil(seconds / 3600)} hours`
}
