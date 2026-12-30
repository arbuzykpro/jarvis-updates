import type { ServiceName } from '../shared/types'
import { AppError } from './errors'
import { limits } from './limits'
import { report } from './services'

type Service = ServiceName
interface Options { service: Service; timeoutMs: number; retries?: number; /** Another model may take over, so a limit is reported at once. */ handOver?: boolean; signal?: AbortSignal; fetcher?: typeof fetch }

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted()
    const abort = () => { clearTimeout(timer); reject(signal!.reason) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, ms)
    signal?.addEventListener('abort', abort, { once: true })
  })

/** Short waits are worth sitting out while someone is listening. Long ones are not. */
const MAX_WAIT_S = 4

/**
 * fetch with a timeout, retries with backoff for temporary failures, and typed errors.
 * The timeout covers the time until the response headers; body reads use readWithin.
 */
export async function request(url: string, init: RequestInit, o: Options): Promise<Response> {
  const retries = o.retries ?? 2
  for (let attempt = 0; ; attempt++) {
    o.signal?.throwIfAborted()
    const timer = new AbortController()
    const timeout = setTimeout(() => timer.abort(), o.timeoutMs)
    const signal = o.signal ? AbortSignal.any([o.signal, timer.signal]) : timer.signal
    let failure: AppError
    try {
      const response = await (o.fetcher ?? fetch)(url, { ...init, signal })
      const model = modelOf(init.body)
      if (model) limits.note(o.service, model, response.headers)
      if (response.ok) { report(o.service, null); return response }
      failure = await toError(response, o.service)
      report(o.service, failure.kind)
    } catch (error) {
      if (o.signal?.aborted) throw o.signal.reason
      failure = timer.signal.aborted ? new AppError('timeout', o.service) : new AppError('offline', o.service)
      void error
    } finally {
      clearTimeout(timeout)
    }
    const temporary = ['offline', 'timeout', 'server', 'rate'].includes(failure.kind) && !(o.handOver && failure.kind === 'rate') && failure.retryAfter <= MAX_WAIT_S
    if (!temporary || attempt >= retries) throw failure
    const wait = failure.retryAfter > 0 ? failure.retryAfter * 1000 : 400 * 2 ** attempt + Math.random() * 200
    await sleep(wait, o.signal)
  }
}

/** Which model a request is for, because each has limits of its own. */
const modelOf = (body: unknown): string => typeof body === 'string' ? /"model":\s*"([^"]+)"/.exec(body)?.[1] ?? '' : body instanceof FormData ? String(body.get('model') ?? '') : ''

async function toError(response: Response, service: Service): Promise<AppError> {
  let detail = ''
  try { detail = (await response.text()).slice(0, 600) } catch { /* status alone is enough */ }
  const retryAfter = Number(response.headers.get('retry-after')) || 0
  const s = response.status
  // The free models of OpenRouter share one limit, which starts again at midnight in Greenwich.
  if (s === 429 && /free-models-per-day/.test(detail)) return new AppError('rate', service, '', Math.ceil((86_400_000 - Date.now() % 86_400_000) / 1000))
  if (/quota_exceeded|insufficient_quota|billing_hard_limit/.test(detail)) return new AppError('credit', service)
  if (/missing_permissions/.test(detail)) return new AppError('auth', service, 'missing_permissions')
  if (/API_KEY_INVALID|API key not valid/i.test(detail)) return new AppError('auth', service)
  if (s === 401 || s === 403) return new AppError('auth', service)
  if (s === 402) return new AppError('credit', service)
  if (s === 429 || s === 498) return new AppError('rate', service, '', retryAfter)
  if (s === 408 || s >= 500) return new AppError('server', service, String(s))
  if (/reference not found|voice_not_found/i.test(detail)) return new AppError('voice', service)
  return new AppError('unknown', service, `${s} ${detail}`)
}

/** Rejects if one body read stalls, so that a dead connection can't hang a reply. */
export async function readWithin<T>(promise: Promise<T>, ms: number, service: Service): Promise<T> {
  let timer: NodeJS.Timeout
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AppError('timeout', service)), ms) })
  try { return await Promise.race([promise, limit]) } finally { clearTimeout(timer!) }
}
