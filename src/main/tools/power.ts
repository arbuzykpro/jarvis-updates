import { z } from 'zod'
import { isMac, isWindows, osascript, powershell, unsupported } from '../os'
import { defineTool, NeedsConfirmation } from '../toolbox'

const windows = {
  lock: '& "$env:SystemRoot\\System32\\rundll32.exe" user32.dll,LockWorkStation',
  sleep: 'Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState("Suspend", $false, $false)',
  restart: '& "$env:SystemRoot\\System32\\shutdown.exe" /r /t 15',
  shutdown: '& "$env:SystemRoot\\System32\\shutdown.exe" /s /t 15'
}
const macos = {
  lock: 'tell application "System Events" to keystroke "q" using {control down, command down}',
  sleep: 'tell application "System Events" to sleep',
  restart: 'tell application "System Events" to restart',
  shutdown: 'tell application "System Events" to shut down'
}

export default defineTool({
  name: 'power',
  description: 'Lock, sleep, restart or shut down the computer. Everything except lock needs confirmation.',
  input: z.object({ action: z.enum(['lock', 'sleep', 'restart', 'shutdown']) }),
  async run({ action }) {
    if (!isWindows && !isMac) unsupported('Power control')
    const execute = async () => {
      await (isMac ? osascript(macos[action]) : powershell(windows[action]))
      const soon = isWindows ? ' in 15 seconds' : ''
      return { started: action, said: { lock: 'The computer is locked.', sleep: 'Going to sleep.', restart: `Restarting${soon}.`, shutdown: `Shutting down${soon}.` }[action] }
    }
    return action === 'lock' ? execute() : new NeedsConfirmation(`${action} the computer`, execute)
  }
})
