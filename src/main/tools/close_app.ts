import { z } from 'zod'
import { isMac, isWindows, matchName, osascript, powershell, unsupported } from '../os'
import { defineTool, NeedsConfirmation } from '../toolbox'

export interface Running { name: string; process: string; pid: number; window: boolean }

/** Ending one of these would take the desktop, the session or JARVIS himself down. */
const VITAL = /^(?:explorer|csrss|winlogon|wininit|dwm|sihost|svchost|lsass|services|smss|fontdrvhost|ctfmon|taskhostw|conhost|runtimebroker|startmenuexperiencehost|shellexperiencehost|shellhost|searchhost|textinputhost|applicationframehost|system|idle|registry|powershell|jarvis)$/i

async function runningApps(): Promise<Running[]> {
  if (isWindows) {
    const rows = JSON.parse(await powershell('$s = (Get-Process -Id $PID).SessionId; ConvertTo-Json -Compress @(Get-Process | Where-Object { $_.SessionId -eq $s } | ForEach-Object { [pscustomobject]@{ p=$_.ProcessName; d=[string]$_.Description; id=$_.Id; w=($_.MainWindowHandle -ne 0) } })')) as { p: string; d: string; id: number; w: boolean }[]
    return rows.flatMap((r) => [{ name: r.d || r.p, process: r.p, pid: r.id, window: r.w }, { name: r.p, process: r.p, pid: r.id, window: r.w }])
  }
  if (isMac) {
    const list = await osascript('tell application "System Events" to get name of every process whose background only is false')
    return list.split(', ').map((name) => ({ name, process: name, pid: 0, window: true }))
  }
  return unsupported('Closing applications')
}

/** Finds the program the user means. One without a window can only be ended by force. */
export function chooseApp(apps: Running[], name: string, force: boolean): { app: Running; force: boolean } | null {
  const visible = matchName(apps.filter((a) => a.window), name)
  const app = visible ?? matchName(apps.filter((a) => !a.window && !VITAL.test(a.process)), name)
  return app && { app, force: force || !visible }
}

/** Says what really happened. Anything short of success is an error, so nobody can call it done. */
export function closeOutcome(name: string, state: string): { said: string; still_running?: boolean } {
  switch (state) {
    case 'closed': return { said: `${name} is closed.` }
    case 'background': return { said: `The window of ${name} is closed, but it is still running in the background. To end it completely, say: force close ${name}.`, still_running: true }
    case 'more': return { said: `I closed one window of ${name}. It still has another one open.`, still_running: true }
    case 'changed': throw new Error(`${name} has changed or closed in the meantime, so I did nothing`)
    case 'refused': throw new Error(`I can't end ${name}. Windows refused, because it protects itself or runs as administrator. You would have to close it yourself`)
    default: throw new Error(`I could not close ${name}. It is still open, and may be asking about unsaved work. To end it anyway, say: force close ${name}`)
  }
}

/** Asks the window to close, then watches for up to five seconds whether it did. */
const ASK = `Add-Type -Name V -Namespace J -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h);'
$p = Get-Process -Id ([int]$env:JARVIS_PID) -ErrorAction SilentlyContinue
if (-not $p -or $p.ProcessName -ne $env:JARVIS_NAME) { 'changed'; exit }
$h = $p.MainWindowHandle
if ($h -eq 0) { 'background'; exit }
[void]$p.CloseMainWindow()
$state = 'open'
for ($i = 0; $i -lt 20; $i++) {
  Start-Sleep -Milliseconds 250
  $p.Refresh()
  if ($p.HasExited) { $state = 'closed'; break }
  if (-not [J.V]::IsWindowVisible($h)) { $state = 'background' }
}
if ($state -eq 'background') { $p.Refresh(); if ($p.MainWindowHandle -ne 0) { $state = 'more' } }
$state`

/** Ends every process of this program, then checks that none is left. */
const FORCE = `$s = (Get-Process -Id $PID).SessionId
$n = [System.Management.Automation.WildcardPattern]::Escape($env:JARVIS_NAME)
function Left { @(Get-Process -Name $n -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $s }) }
Left | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 1500
if ((Left).Count) { 'refused' } else { 'closed' }`

/** Asks the windows of this process to close, for a button the user has pressed twice. */
export async function closeProcess(process: string): Promise<string> {
  const app = (await runningApps()).find((a) => a.process === process && a.window)
  if (!app) throw new Error('It is not open any more, or has no window')
  return closeOutcome(app.name, await powershell(ASK, { JARVIS_PID: String(app.pid), JARVIS_NAME: app.process })).said
}

export default defineTool({
  name: 'close_app',
  description: 'Close a running application. Use force only when closing did not work or the user asks for it. Needs confirmation. The result says whether it really closed.',
  input: z.object({ name: z.string().min(1).max(100), force: z.boolean().optional() }),
  async run({ name, force = false }) {
    const found = chooseApp(await runningApps(), name, force)
    if (!found) throw new Error(`"${name}" does not appear to be running.`)
    const { app } = found
    if (found.force && VITAL.test(app.process)) throw new Error(`I won't force ${app.name} to quit, because Windows needs it`)
    return new NeedsConfirmation(found.force ? `Force ${app.name} to quit, which loses anything unsaved in it` : `Close ${app.name}`, async () => {
      if (isMac) {
        if (found.force) throw new Error('Forcing an application to quit is not supported on this operating system')
        await osascript('on run argv\ntell application (item 1 of argv) to quit\nend run', app.name)
        return closeOutcome(app.name, (await runningApps()).some((a) => a.name === app.name) ? 'open' : 'closed')
      }
      return closeOutcome(app.name, await powershell(found.force ? FORCE : ASK, { JARVIS_PID: String(app.pid), JARVIS_NAME: app.process }))
    })
  }
})
