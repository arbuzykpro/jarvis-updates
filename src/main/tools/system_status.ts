import os from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'
import { isMac, isWindows, mac, powershell } from '../os'
import { defineTool } from '../toolbox'

const cpuTimes = () => os.cpus().reduce((sum, { times }) => {
  const total = Object.values(times).reduce((a, b) => a + b, 0)
  return { idle: sum.idle + times.idle, total: sum.total + total }
}, { idle: 0, total: 0 })

export async function battery(): Promise<{ percent: number; plugged_in: boolean } | string> {
  try {
    if (isWindows) {
      const out = await powershell('$b = Get-CimInstance Win32_Battery | Select-Object -First 1; if ($b) { "$($b.EstimatedChargeRemaining),$($b.BatteryStatus)" }')
      if (!out) return 'no battery'
      const [percent, status] = out.split(',').map(Number) as [number, number]
      return { percent, plugged_in: status !== 1 }
    }
    if (isMac) {
      const out = await mac('/usr/bin/pmset', ['-g', 'batt'])
      const percent = /(\d+)%/.exec(out)?.[1]
      return percent ? { percent: Number(percent), plugged_in: out.includes('AC Power') } : 'no battery'
    }
  } catch { /* fall through */ }
  return 'unavailable'
}

export default defineTool({
  name: 'system_status',
  description: 'CPU load, memory use, battery and uptime of this computer.',
  input: z.object({}),
  async run() {
    const before = cpuTimes()
    const [power] = await Promise.all([battery(), wait(400)])
    const after = cpuTimes()
    const gb = (n: number) => Math.round(n / 1024 ** 3 * 10) / 10
    return {
      cpu_percent: Math.round(100 * (1 - (after.idle - before.idle) / Math.max(1, after.total - before.total))),
      memory: { used_gb: gb(os.totalmem() - os.freemem()), total_gb: gb(os.totalmem()), percent: Math.round(100 * (1 - os.freemem() / os.totalmem())) },
      battery: power,
      uptime_hours: Math.round(os.uptime() / 360) / 10
    }
  }
})
