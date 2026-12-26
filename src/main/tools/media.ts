import { z } from 'zod'
import { isMac, isWindows, osascript, powershell, unsupported } from '../os'
import { defineTool } from '../toolbox'

const KEYS = { play_pause: 0xb3, next: 0xb0, previous: 0xb1, stop: 0xb2 }
const MAC = { play_pause: 'playpause', next: 'next track', previous: 'previous track', stop: 'pause' }

export default defineTool({
  name: 'media',
  description: 'Control whatever is playing music or video.',
  input: z.object({ action: z.enum(['play_pause', 'next', 'previous', 'stop']) }),
  async run({ action }) {
    if (isWindows) {
      await powershell(`Add-Type -Name K -Namespace J -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);'
$k = [byte]$env:JARVIS_KEY; [J.K]::keybd_event($k,0,1,[UIntPtr]::Zero); [J.K]::keybd_event($k,0,3,[UIntPtr]::Zero)`, { JARVIS_KEY: String(KEYS[action]) })
      return { sent: action, note: 'The key press was sent; whether a player responded is unknown.' }
    }
    if (isMac) {
      for (const player of ['Spotify', 'Music']) {
        if ((await osascript(`application "${player}" is running`)) === 'true') {
          await osascript(`tell application "${player}" to ${MAC[action]}`)
          return { sent: action, player }
        }
      }
      throw new Error('Neither Spotify nor Music is running.')
    }
    return unsupported('Media control')
  }
})
