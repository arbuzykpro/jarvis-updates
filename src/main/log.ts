import { appendFileSync, renameSync, statSync } from 'node:fs'
import { AppError } from './errors'

/** Removes anything that looks like a key, whatever a message may contain. */
export const redact = (s: string): string => s.replace(/\b(?:sk|gsk|AIza|xi|ghp|github_pat)[-_\w]{8,}/g, '[key]').replace(/Bearer\s+\S+/gi, 'Bearer [key]').replace(/\b[\w-]{32,}\b/g, '[long value]')

/** Keeps JARVIS running after an unexpected error, and writes down what happened. */
export function keepRunning(path: string): (error: unknown) => void {
  const write = (error: unknown) => {
    const text = error instanceof AppError ? `${error.service} ${error.kind}` : error instanceof Error ? (error.stack ?? error.message).split('\n').slice(0, 6).join('\n') : String(error)
    const line = `${new Date().toISOString()} ${redact(text)}\n`
    console.error('[unexpected]', line)
    try {
      try { if (statSync(path).size > 300_000) renameSync(path, `${path}.old`) } catch { /* no log yet */ }
      appendFileSync(path, line)
    } catch { /* a full disk must not stop him either */ }
  }
  process.on('uncaughtException', write)
  process.on('unhandledRejection', write)
  return write
}
