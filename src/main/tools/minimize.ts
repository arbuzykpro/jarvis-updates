import { z } from 'zod'
import { act, findWindow, listWindows } from '../desktop'
import { isWindows, powershell, unsupported } from '../os'
import { defineTool } from '../toolbox'

/** The same as Win+M and Win+Shift+M. Counts the windows somebody can see, before and after, to know whether it worked. */
export const ALL = `Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class W {
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", EntryPoint="GetWindowLongW")] static extern int Style(IntPtr h, int i);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  public static int Open() {
    int n = 0;
    EnumWindows((h, p) => {
      int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4);
      if (IsWindowVisible(h) && !IsIconic(h) && cloaked == 0 && GetWindowTextLength(h) > 0 && (Style(h, -16) & 0x20000) != 0) n++;
      return true;
    }, IntPtr.Zero);
    return n;
  }
}
'@
$before = [W]::Open(); $after = $before
if ($env:JARVIS_DO -ne 'look') {
  $shell = New-Object -ComObject Shell.Application
  if ($env:JARVIS_DO -eq 'restore') { $shell.UndoMinimizeAll() } else { $shell.MinimizeAll() }
  for ($i = 0; $i -lt 10; $i++) { Start-Sleep -Milliseconds 200; $now = [W]::Open(); if ($i -gt 1 -and $now -eq $after) { break }; $after = $now }
}
"$before,$after"`

/** Says what really happened. */
export function allOutcome(action: 'minimize' | 'restore', before: number, after: number): { said: string } {
  if (action === 'restore') return { said: after > before ? 'Your windows are back.' : 'There was nothing to bring back.' }
  if (!before) return { said: 'Everything is minimised already.' }
  if (after >= before) throw new Error('Windows did not minimise anything')
  return { said: after ? `Everything is minimised, apart from ${after === 1 ? 'one window that does' : `${after} windows that do`} not allow it.` : 'Everything is minimised.' }
}

export default defineTool({
  name: 'minimize',
  description: 'Minimise every open window at once, or bring them all back. With an app name, only the windows of that app. Nothing is closed.',
  input: z.object({ action: z.enum(['minimize', 'restore']), app: z.string().min(1).max(100).optional().describe('Leave out for all windows') }),
  async run({ action, app }) {
    if (!isWindows) return unsupported('Minimising windows')
    if (!app) {
      const [before, after] = (await powershell(ALL, { JARVIS_DO: action })).split(',').map(Number)
      return allOutcome(action, before!, after!)
    }
    const w = await findWindow(app)
    const windows = (await listWindows()).filter((x) => x.pid === w.pid && x.minimized === (action === 'restore')).slice(0, 8)
    for (const x of windows) await act(x, action)
    const name = w.app || w.title
    return { said: action === 'minimize' ? `${name} is minimised${windows.length ? '' : ' already'}.` : `${name} is back.` }
  }
})
