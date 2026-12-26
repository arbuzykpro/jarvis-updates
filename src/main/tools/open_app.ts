import { z } from 'zod'
import { isMac, isWindows, mac, matchName, powershell, unsupported } from '../os'
import { defineTool } from '../toolbox'

interface Installed { name: string; id: string }
let cache: { at: number; apps: Installed[] } | null = null

/** Only applications that are really installed can be opened, never a path or a command. */
async function installedApps(): Promise<Installed[]> {
  if (cache && Date.now() - cache.at < 600_000) return cache.apps
  let apps: Installed[] = []
  if (isWindows) {
    const json = JSON.parse(await powershell('ConvertTo-Json -Compress @(Get-StartApps | Select-Object Name,AppID)')) as { Name: string; AppID: string }[]
    apps = json.map((a) => ({ name: a.Name, id: a.AppID }))
  } else if (isMac) {
    for (const dir of ['/Applications', '/System/Applications', '/System/Applications/Utilities']) {
      const list = await mac('/bin/ls', [dir]).catch(() => '')
      apps.push(...list.split('\n').filter((n) => n.endsWith('.app')).map((n) => ({ name: n.slice(0, -4), id: `${dir}/${n}` })))
    }
  } else unsupported('Opening applications')
  cache = { at: Date.now(), apps }
  return apps
}

export default defineTool({
  name: 'open_app',
  description: 'Open an installed application by name.',
  input: z.object({ name: z.string().min(1).max(100) }),
  async run({ name }) {
    const app = matchName(await installedApps(), name)
    if (!app) throw new Error(`No installed application matches "${name}".`)
    if (isMac) await mac('/usr/bin/open', ['-a', app.id])
    else await powershell('Start-Process -FilePath "$env:SystemRoot\\explorer.exe" -ArgumentList ("shell:AppsFolder\\" + $env:JARVIS_APP)', { JARVIS_APP: app.id })
    return { opened: app.name }
  }
})
