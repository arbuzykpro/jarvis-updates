import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { join } from 'node:path'

/**
 * The only place that starts other programs. Every script is a fixed string in the source code.
 * Values are passed as environment variables or arguments, never pasted into the script,
 * so nothing the model writes can become a command.
 */
function run(file: string, args: string[], env: Record<string, string> = {}, timeout = 12_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { env: { ...process.env, ...env }, timeout, windowsHide: true, maxBuffer: 4_000_000 }, (error, stdout) => {
      if (error) reject(new Error('The operating system refused that request.'))
      else resolve(stdout.trim())
    })
  })
}

export const isWindows = process.platform === 'win32'
export const isMac = process.platform === 'darwin'

export function powershell(script: string, env: Record<string, string> = {}, timeout?: number): Promise<string> {
  const exe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const full = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`
  return run(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(full, 'utf16le').toString('base64')], env, timeout)
}
/** The same, for a fixed script that goes on reading lines until its input ends. */
export function powershellLive(script: string): ChildProcessWithoutNullStreams {
  const exe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return spawn(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; ${script}`, 'utf16le').toString('base64')], { windowsHide: true })
}
export const osascript = (script: string, ...args: string[]): Promise<string> => run('/usr/bin/osascript', ['-e', script, ...args])
export const mac = (file: '/usr/bin/open' | '/usr/bin/pmset' | '/bin/ls', args: string[]): Promise<string> => run(file, args)

export const unsupported = (what: string): never => {
  throw new Error(`${what} is not supported on this operating system.`)
}

/** Picks the best match for a spoken application name. */
export function matchName<T extends { name: string }>(items: T[], query: string): T | null {
  const clean = (s: string) => s.toLowerCase().replace(/\.app$|\.exe$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const q = clean(query)
  if (!q) return null
  let best: T | null = null
  let bestScore = 0
  for (const item of items) {
    const n = clean(item.name)
    if (!n) continue
    const words = q.split(' ')
    let score = 0
    if (n === q) score = 100
    else if (n.startsWith(`${q} `)) score = 80
    else if (` ${n} `.includes(` ${q} `)) score = 70
    else if (words.every((w) => n.split(' ').includes(w))) score = 60
    else if (n.replaceAll(' ', '') === q.replaceAll(' ', '')) score = 90
    else if (q.length >= 4 && n.includes(q)) score = 40
    if (score > 0) score -= Math.min(20, n.length / 5) + (/uninstall|readme|help|manual/.test(n) ? 50 : 0)
    if (score > bestScore) { bestScore = score; best = item }
  }
  return best
}
