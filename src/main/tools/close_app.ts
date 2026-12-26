import { z } from 'zod'
import { isMac, isWindows, matchName, osascript, powershell, unsupported } from '../os'
import { defineTool, NeedsConfirmation } from '../toolbox'

interface Running { name: string; process: string; pid: number }

async function runningApps(): Promise<Running[]> {
  if (isWindows) {
    const rows = JSON.parse(await powershell('ConvertTo-Json -Compress @(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [pscustomobject]@{ p=$_.ProcessName; d=[string]$_.Description; id=$_.Id } })')) as { p: string; d: string; id: number }[]
    return rows.flatMap((r) => [{ name: r.d || r.p, process: r.p, pid: r.id }, { name: r.p, process: r.p, pid: r.id }])
  }
  if (isMac) {
    const list = await osascript('tell application "System Events" to get name of every process whose background only is false')
    return list.split(', ').map((name) => ({ name, process: name, pid: 0 }))
  }
  return unsupported('Closing applications')
}

export default defineTool({
  name: 'close_app',
  description: 'Close a running application politely, so it can offer to save work. Needs confirmation.',
  input: z.object({ name: z.string().min(1).max(100) }),
  async run({ name }) {
    const app = matchName(await runningApps(), name)
    if (!app) throw new Error(`"${name}" does not appear to be running.`)
    return new NeedsConfirmation(`Close ${app.name}`, async () => {
      if (isMac) await osascript('on run argv\ntell application (item 1 of argv) to quit\nend run', app.name)
      else {
        const sent = await powershell('$p = Get-Process -Id ([int]$env:JARVIS_PID); if ($p.ProcessName -ne $env:JARVIS_NAME) { throw "changed" }; $p.CloseMainWindow()', { JARVIS_PID: String(app.pid), JARVIS_NAME: app.process })
        if (!/true/i.test(sent)) throw new Error(`${app.name} did not accept the request to close.`)
      }
      return { asked_to_close: app.name, note: 'It may be asking about unsaved work.' }
    })
  }
})
