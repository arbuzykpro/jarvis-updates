import { isWindows, powershell } from './os'
import type { Program } from '../shared/types'

/** Parts of Windows and JARVIS himself. Closing them would not help, or would do harm. */
export const OWN = /^(?:memory compression|explorer|csrss|winlogon|wininit|dwm|sihost|svchost|lsass|services|smss|fontdrvhost|ctfmon|taskhostw|conhost|runtimebroker|startmenuexperiencehost|shellexperiencehost|shellhost|searchhost|searchindexer|textinputhost|applicationframehost|system|idle|registry|powershell|jarvis|electron|msmpeng|secure system|vmmem\w*|wmiprvse|audiodg|spoolsv)$/i

export interface Row { p: string; d: string; w: boolean; m: number }

/** Adds up the processes of each program, the largest first. */
export function topPrograms(rows: Row[], most = 6): Program[] {
  const all = new Map<string, Program>()
  for (const r of rows) {
    if (OWN.test(r.p)) continue
    const now = all.get(r.p) ?? { name: r.d.trim() || r.p, process: r.p, mb: 0, window: false }
    now.mb += r.m
    // The process with the window knows the best name.
    if (r.w) { now.window = true; now.name = r.d.trim() || r.p }
    all.set(r.p, now)
  }
  return [...all.values()].map((p) => ({ ...p, mb: Math.round(p.mb) })).filter((p) => p.mb >= 50).sort((a, b) => b.mb - a.mb).slice(0, most)
}

export async function programs(): Promise<Program[]> {
  if (!isWindows) return []
  return topPrograms(JSON.parse(await powershell('$s = (Get-Process -Id $PID).SessionId; ConvertTo-Json -Compress @(Get-Process | Where-Object { $_.SessionId -eq $s } | ForEach-Object { [pscustomobject]@{ p=$_.ProcessName; d=[string]$_.Description; w=($_.MainWindowHandle -ne 0); m=[math]::Round($_.WorkingSet64/1MB) } })')) as Row[])
}

export const sizeText = (mb: number): string => mb >= 1000 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`

/** Tells once when memory runs short, and again only after it has been fine in between. */
export class Guard {
  private looks = 0
  private told = false
  /** Called once a minute with the memory in use, in percent. */
  look(ram: number): boolean {
    if (ram < 82) this.told = false
    this.looks = ram >= 90 ? this.looks + 1 : 0
    if (this.looks < 2 || this.told) return false
    this.told = true
    return true
  }
}

export function guardLine(ram: number, top: Program[]): string {
  const two = top.slice(0, 2).map((p) => `${p.name} uses ${sizeText(p.mb)}`)
  return `Memory is ${ram}% full.${two.length ? ` ${two.join(' and ')}.` : ''} Closing something would help.`
}

/** Names of everything that runs in a window or in the tray. Minecraft runs as Java, so there the title of the window tells more. */
export async function running(): Promise<string[]> {
  if (!isWindows) return []
  const out = await powershell('$s = (Get-Process -Id $PID).SessionId; (Get-Process | Where-Object { $_.SessionId -eq $s } | ForEach-Object { $_.ProcessName; $_.Description; if ($_.ProcessName -like "java*") { $_.MainWindowTitle } }) -join "`n"')
  return [...new Set(out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))]
}
