import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { join } from 'node:path'
import { z } from 'zod'
import { addUsage, dayKey, reached, type Limit, type UsageLog } from '../shared/usage'
import { isWindows, powershellLive } from './os'
import { JsonFile } from './store'

/** Tells every five seconds which program is in front, and how long nobody has touched the computer. It never reads titles or contents. */
const SCRIPT = `Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class T {
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, Each e, IntPtr p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref L l);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint p);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint f, StringBuilder s, ref int n);
  [DllImport("powrprof.dll")] static extern uint CallNtPowerInformation(int l, IntPtr a, uint b, out uint o, uint n);
  [StructLayout(LayoutKind.Sequential)] struct L { public uint size, time; }
  static string PathOf(uint pid) {
    IntPtr h = OpenProcess(0x1000, false, pid); if (h == IntPtr.Zero) return "";
    StringBuilder s = new StringBuilder(1024); int n = 1024; bool ok = QueryFullProcessImageName(h, 0, s, ref n); CloseHandle(h);
    return ok ? s.ToString() : "";
  }
  public static void Run() {
    Thread end = new Thread(delegate() { while (Console.In.ReadLine() != null) { } Environment.Exit(0); }); end.IsBackground = true; end.Start();
    Dictionary<string, string> names = new Dictionary<string, string>();
    while (true) {
      try {
        IntPtr w = GetForegroundWindow(); uint pid; GetWindowThreadProcessId(w, out pid); string path = pid == 0 ? "" : PathOf(pid);
        if (path.EndsWith("ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase)) {
          uint inner = 0; uint outer = pid;
          EnumChildWindows(w, delegate(IntPtr c, IntPtr x) { uint q; GetWindowThreadProcessId(c, out q); if (q != outer && q != 0) { inner = q; return false; } return true; }, IntPtr.Zero);
          if (inner != 0) path = PathOf(inner);
        }
        string name;
        if (!names.TryGetValue(path, out name)) { name = ""; try { if (path != "") name = FileVersionInfo.GetVersionInfo(path).FileDescription; } catch (Exception) { } names[path] = name = name ?? ""; }
        StringBuilder kind = new StringBuilder(256); GetClassName(w, kind, 256);
        L l = new L(); l.size = 8; GetLastInputInfo(ref l); uint idle = unchecked((uint)Environment.TickCount - l.time) / 1000;
        uint state = 0; CallNtPowerInformation(16, IntPtr.Zero, 0, out state, 4);
        string text = System.IO.Path.GetFileNameWithoutExtension(path) + "\\n" + name + "\\n" + kind;
        Console.Out.WriteLine(idle + " " + ((state & 2) != 0 ? 1 : 0) + " " + Convert.ToBase64String(Encoding.UTF8.GetBytes(text))); Console.Out.Flush();
      } catch (Exception) { }
      Thread.Sleep(5000);
    }
  }
}
'@
[T]::Run()`

/** Parts of Windows that are in front without being used. */
const IGNORED = /^(?:LockApp|LogonUI|SearchHost|SearchApp|StartMenuExperienceHost|ShellExperienceHost|ScreenClippingHost|TextInputHost|Idle|dwm)$/i
const AWAY = 120
/** A film keeps the screen on, but not for ever. */
const WATCHING = 3 * 3600
/** The longest time one look may stand for. More means that the computer slept. */
const STEP = 12

export interface Look { app: string; idle: number; playing: boolean }
/** Reads one line of the helper. Null when nothing that counts is in front. */
export function readLook(line: string): Look | null {
  const [, idle, playing, text] = /^(\d+) ([01]) ([A-Za-z0-9+/=]+)$/.exec(line.trim()) ?? []
  if (!text) return null
  const [exe = '', description = '', kind = ''] = Buffer.from(text, 'base64').toString('utf8').split('\n')
  if (!exe || IGNORED.test(exe)) return null
  const app = /^javaw?$/i.test(exe) ? (/^GLFW|LWJGL/.test(kind) ? 'Minecraft' : 'Java') : /^steamwebhelper$/i.test(exe) ? 'Steam' : /^explorer$/i.test(exe) ? 'File Explorer' : description.trim() || exe
  return { app: app.replace(/[\u0000-\u001f]/g, ' ').slice(0, 80), idle: Number(idle), playing: playing === '1' }
}
export const counts = (l: Look): boolean => l.idle < AWAY || (l.playing && l.idle < WATCHING)

interface Saved { log: UsageLog; told: { day: string; apps: string[] } }
const schema = z.object({
  log: z.record(z.string().regex(/^\d{4}-\d\d-\d\d$/), z.record(z.string().max(80), z.number().min(0).max(90_000))),
  told: z.object({ day: z.string(), apps: z.array(z.string()) }).default({ day: '', apps: [] })
})

/** Counts how long each program is in front. Off until the user switches it on, and kept on this computer only. */
export class ScreenTime {
  private readonly file: JsonFile<Saved>
  private log: UsageLog
  private helper: ChildProcessWithoutNullStreams | null = null
  private last = 0
  private saved = 0
  private wanted = false
  private failures = 0

  constructor(dir: string, private readonly limits: () => Limit[], private readonly over: (limit: Limit) => void) {
    this.file = new JsonFile<Saved>(join(dir, 'screen-time.json'), { log: {}, told: { day: '', apps: [] } }, (raw) => schema.parse(raw))
    this.log = this.file.get().log
  }
  get usage(): UsageLog { return this.log }
  get running(): boolean { return this.wanted }

  set(on: boolean): void {
    if (on === this.wanted || (on && !isWindows)) return
    this.wanted = on
    if (on) { this.failures = 0; this.start() } else { this.helper?.stdin.end(); this.helper = null; this.save() }
  }
  private start(): void {
    const helper = powershellLive(SCRIPT)
    this.helper = helper
    this.last = Date.now()
    let rest = ''
    helper.stdout.setEncoding('utf8').on('data', (text: string) => {
      const lines = (rest + text).split('\n')
      rest = lines.pop()!.slice(-4000)
      for (const line of lines) { this.failures = 0; this.look(readLook(line), Date.now()) }
    })
    helper.stdin.on('error', () => {})
    helper.on('error', () => {})
    helper.on('close', () => {
      if (this.helper !== helper) return
      this.helper = null
      // It is started again a few times, and then left alone.
      if (this.wanted && ++this.failures < 5) setTimeout(() => { if (this.wanted && !this.helper) this.start() }, 5000 * this.failures).unref()
    })
  }
  look(look: Look | null, now: number): void {
    const seconds = Math.min(STEP, Math.max(0, (now - this.last) / 1000))
    this.last = now
    if (!look || !counts(look)) return
    this.log = addUsage(this.log, look.app, seconds, now)
    this.warn(now)
    if (now - this.saved > 60_000) this.save(now)
  }
  /** Mentions each limit once a day. */
  private warn(now: number): void {
    const day = dayKey(now)
    const told = this.file.get().told.day === day ? this.file.get().told.apps : []
    for (const limit of reached(this.limits(), this.log[day])) {
      const id = `${limit.app.toLowerCase()} ${limit.minutes}`
      if (told.includes(id)) continue
      told.push(id)
      this.file.set({ log: this.log, told: { day, apps: told } })
      this.over(limit)
    }
  }
  private save(now = Date.now()): void {
    this.saved = now
    if (this.log !== this.file.get().log) this.file.set({ ...this.file.get(), log: this.log })
  }
  stop(): void { this.set(false) }
  clear(): void { this.log = {}; this.file.set({ log: {}, told: { day: '', apps: [] } }) }
}
