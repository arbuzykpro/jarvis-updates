import { z } from 'zod'
import { isMac, isWindows, osascript, powershell, unsupported } from '../os'
import { defineTool } from '../toolbox'

/** Windows Core Audio, which can read and set an exact level. */
const CORE_AUDIO = `Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int a(); int b(); int c(); int d();
  int SetMasterVolumeLevelScalar(float level, Guid context); int e();
  int GetMasterVolumeLevelScalar(out float level); int f(); int g(); int h(); int i();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, Guid context);
  int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int context, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int a(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumerator { }
public static class Vol {
  static IAudioEndpointVolume Get() {
    IMMDevice d; Marshal.ThrowExceptionForHR(((IMMDeviceEnumerator)new Enumerator()).GetDefaultAudioEndpoint(0, 1, out d));
    var id = typeof(IAudioEndpointVolume).GUID; object o; Marshal.ThrowExceptionForHR(d.Activate(ref id, 23, IntPtr.Zero, out o));
    return (IAudioEndpointVolume)o;
  }
  public static float Level { get { float v; Marshal.ThrowExceptionForHR(Get().GetMasterVolumeLevelScalar(out v)); return v; } set { Marshal.ThrowExceptionForHR(Get().SetMasterVolumeLevelScalar(value, Guid.Empty)); } }
  public static bool Mute { get { bool m; Marshal.ThrowExceptionForHR(Get().GetMute(out m)); return m; } set { Marshal.ThrowExceptionForHR(Get().SetMute(value, Guid.Empty)); } }
}
'@
`

export default defineTool({
  name: 'volume',
  description: 'Read or change the system volume. "change" is relative, such as 10 or -10.',
  input: z.object({ level: z.number().min(0).max(100).optional(), change: z.number().min(-100).max(100).optional(), mute: z.boolean().optional() }),
  async run({ level, change, mute }) {
    if (isWindows) {
      const out = await powershell(`${CORE_AUDIO}
if ($env:JARVIS_LEVEL) { [Vol]::Level = [float]$env:JARVIS_LEVEL / 100 }
if ($env:JARVIS_CHANGE) { [Vol]::Level = [Math]::Max(0, [Math]::Min(1, [Vol]::Level + [float]$env:JARVIS_CHANGE / 100)) }
if ($env:JARVIS_MUTE) { [Vol]::Mute = $env:JARVIS_MUTE -eq 'true' }
"$([Math]::Round([Vol]::Level * 100)),$([Vol]::Mute)"`, { JARVIS_LEVEL: level?.toString() ?? '', JARVIS_CHANGE: change?.toString() ?? '', JARVIS_MUTE: mute?.toString() ?? '' })
      const [now, muted] = out.split(',')
      return { volume: Number(now), muted: muted === 'True' }
    }
    if (isMac) {
      const current = Number(await osascript('output volume of (get volume settings)'))
      const target = level ?? (change === undefined ? undefined : Math.max(0, Math.min(100, current + change)))
      if (target !== undefined) await osascript('on run argv\nset volume output volume ((item 1 of argv) as integer)\nend run', String(Math.round(target)))
      if (mute !== undefined) await osascript(mute ? 'set volume with output muted' : 'set volume without output muted')
      return { volume: target ?? current, ...(mute === undefined ? {} : { muted: mute }) }
    }
    return unsupported('Volume control')
  }
})
