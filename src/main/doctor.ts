import os from 'node:os'
import type { Finding } from '../shared/types'
import { powershell } from './os'
import { OWN, sizeText } from './programs'

export interface Vitals { cpu: number; ram: number; freeGb: number; disk: number; hours: number; startup: number; plan: string; reboot: boolean; battery: number | null; rows: { p: string; d: string; w: boolean; m: number; c: number }[] }

/** Two looks two seconds apart show which program keeps the processor busy. */
const SCRIPT = `$s=(Get-Process -Id $PID).SessionId; $a=@{}; Get-Process | ForEach-Object { try { $a[$_.Id]=$_.TotalProcessorTime.TotalMilliseconds } catch {} }; $t=[Diagnostics.Stopwatch]::StartNew(); Start-Sleep -Milliseconds 2000; $n=[Environment]::ProcessorCount; $e=0
$rows=@(Get-Process | Where-Object { $_.Id -ne $PID } | ForEach-Object { $c=0; try { if($a.ContainsKey($_.Id)){ $c=100*($_.TotalProcessorTime.TotalMilliseconds-$a[$_.Id])/($t.ElapsedMilliseconds*$n) } } catch {}; [pscustomobject]@{ p=$_.ProcessName; d=[string]$_.Description; w=($_.MainWindowHandle -ne 0); m=[math]::Round($_.WorkingSet64/1MB); c=[math]::Round($c,1); u=($_.SessionId -eq $s) } } | Where-Object { $_.u -and ($_.m -ge 50 -or $_.c -ge 1) } | Select-Object p,d,w,m,c)
$start=0; foreach($k in 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder') { if(Test-Path $k){ $i=Get-Item $k; foreach($v in $i.GetValueNames()){ $b=$i.GetValue($v); if($b -is [byte[]] -and $b.Length -gt 0 -and ($b[0] % 2) -eq 0){ $start++ } } } }
$plan=''; try { $plan=(powercfg /getactivescheme) -replace '.*:\\s*([0-9a-f-]{36}).*','$1' } catch {}
$rb=Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired'
ConvertTo-Json -Compress -Depth 3 @{ rows=$rows; startup=$start; plan=[string]$plan; reboot=$rb }`

export async function vitals(health: { cpu: number; ram: number; disk: number; freeGb: number }, battery: number | null): Promise<Vitals> {
  const r = JSON.parse(await powershell(SCRIPT, {}, 20_000)) as Pick<Vitals, 'startup' | 'plan' | 'reboot' | 'rows'>
  return { ...r, rows: Array.isArray(r.rows) ? r.rows : r.rows ? [r.rows] : [], ...health, hours: os.uptime() / 3600, battery }
}

/** Turns the measurements into a few plain findings, the worst first. */
export function diagnose(v: Vitals): Finding[] {
  const out: Finding[] = [], all = new Map<string, { name: string; cpu: number; mb: number; mine: boolean }>()
  for (const r of v.rows) {
    const p = all.get(r.p) ?? { name: '', cpu: 0, mb: 0, mine: !OWN.test(r.p) }
    p.cpu += r.c; p.mb += r.m
    if (!p.name || r.w) p.name = r.d.trim() || r.p
    all.set(r.p, p)
  }
  const list = [...all].map(([process, p]) => ({ process, ...p })), close = (p: { process: string; mine: boolean }) => p.mine ? { process: p.process } : {}
  for (const p of list.filter((x) => x.cpu >= 15).sort((a, b) => b.cpu - a.cpu).slice(0, 3)) out.push({ level: p.cpu >= 35 ? 'bad' : 'hint', title: `${p.name} keeps the processor busy`, text: `It uses ${Math.round(p.cpu)}% of the whole processor right now.${p.mine ? ' If you don\'t need it, close it.' : ' It belongs to Windows and is normally done after a while.'}`, ...close(p) })
  if (v.cpu >= 85 && !out.length) out.push({ level: 'hint', title: 'Many programs share the processor', text: `It is at ${v.cpu}%, but no single program is to blame. Close what you don't need.` })
  if (v.ram >= 80) {
    const top = list.filter((p) => p.mine && p.mb >= 300).sort((a, b) => b.mb - a.mb).slice(0, 3)
    out.push({ level: v.ram >= 90 ? 'bad' : 'hint', title: `The memory is ${v.ram}% full`, text: 'When it is full, Windows moves things to the disk, and everything becomes slow.' })
    for (const p of top) out.push({ level: 'hint', title: `${p.name} uses ${sizeText(p.mb)} of memory`, text: 'Closing it frees that memory.', process: p.process })
  }
  if (v.disk >= 90 || v.freeGb < 15) out.push({ level: v.freeGb < 8 ? 'bad' : 'hint', title: `Only ${v.freeGb} GB are free on the disk`, text: 'Windows needs some room to work. Its own clean-up shows what can go.', link: 'storage' })
  if (v.reboot) out.push({ level: 'hint', title: 'An update waits for a restart', text: 'Windows may work on it in the background until then.', link: 'update' })
  if (v.hours >= 24 * 7) out.push({ level: 'hint', title: `Running for ${Math.floor(v.hours / 24)} days without a restart`, text: 'A restart clears up a lot. Shutting down is not the same in Windows.' })
  if (v.startup >= 8) out.push({ level: 'hint', title: `${v.startup} programs start with Windows`, text: 'Switch off those you don\'t need right after the start.', link: 'startup' })
  if (/^a1841308/i.test(v.plan) || (v.battery !== null && v.battery <= 20)) out.push({ level: 'hint', title: 'Windows is saving power', text: 'That makes the processor slower. Plug in the charger or choose another power mode.', link: 'power' })
  const order = { bad: 0, hint: 1, good: 2 }
  out.sort((a, b) => order[a.level] - order[b.level])
  if (!out.length) out.push({ level: 'good', title: 'This computer is healthy', text: `The processor is at ${v.cpu}%, the memory at ${v.ram}%, and ${v.freeGb} GB are free on the disk.` })
  return out
}
export const sayFindings = (f: Finding[]): string => f[0]!.level === 'good' ? `Everything looks fine. ${f[0]!.text}` : `I found ${f.length === 1 ? 'one thing' : `${f.length} things`}. ${f.slice(0, 2).map((x) => `${x.title}. ${x.text}`).join(' ')}${f.length > 2 ? ' The rest is on the screen.' : ''}`
