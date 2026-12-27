import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Away } from '../shared/types'

/** Tailscale puts the user's own devices on one private network, wherever they are. JARVIS only looks whether it is ready. */
const PLACES = process.platform === 'win32' ? [join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Tailscale', 'tailscale.exe')]
  : process.platform === 'darwin' ? ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale'] : ['/usr/bin/tailscale']

/** Understands the answer of "tailscale status --json". */
export function readStatus(json: string): Away {
  const s = JSON.parse(json) as { BackendState?: string; Self?: { TailscaleIPs?: string[] }; Peer?: Record<string, { OS?: string; Online?: boolean }> | null }
  const address = s.Self?.TailscaleIPs?.find((ip) => /^100\.\d+\.\d+\.\d+$/.test(ip))
  if (s.BackendState === 'NeedsLogin' || s.BackendState === 'NeedsMachineAuth') return { state: 'signed-out' }
  if (s.BackendState !== 'Running' || !address) return { state: 'off' }
  const phones = Object.values(s.Peer ?? {}).filter((p) => p.OS === 'iOS')
  return { state: phones.length ? 'ready' : 'no-phone', phoneOnline: phones.some((p) => p.Online === true) }
}

export async function away(): Promise<Away> {
  const program = PLACES.find((p) => existsSync(p))
  if (!program) return { state: 'missing' }
  return new Promise((done) => {
    execFile(program, ['status', '--json'], { timeout: 5000, windowsHide: true, maxBuffer: 8_000_000 }, (_error, out) => { try { done(readStatus(out)) } catch { done({ state: 'off' }) } })
  })
}

/** The window of Tailscale itself, where the user signs in and switches it on. */
export const tailscaleApp = (): string | null => process.platform === 'win32' ? PLACES.map((p) => p.replace(/tailscale\.exe$/, 'tailscale-ipn.exe')).find((p) => existsSync(p)) ?? null
  : process.platform === 'darwin' && existsSync('/Applications/Tailscale.app') ? '/Applications/Tailscale.app' : null
