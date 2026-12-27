import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { z } from 'zod'
import { isWindows, powershellLive } from './os'

/** Reads one short line per movement. Only numbers and base64 ever reach it, and it can do nothing but move the mouse and press keys. */
const SCRIPT = `Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class R {
  [DllImport("user32.dll")] static extern uint SendInput(uint n, I[] i, int size);
  [StructLayout(LayoutKind.Sequential)] struct M { public int x, y; public uint d, f, t; public IntPtr e; }
  [StructLayout(LayoutKind.Sequential)] struct K { public ushort v, s; public uint f, t; public IntPtr e; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public M m; [FieldOffset(0)] public K k; }
  [StructLayout(LayoutKind.Sequential)] struct I { public uint t; public U u; }
  static void Send(I i) { SendInput(1, new I[] { i }, Marshal.SizeOf(typeof(I))); }
  static void Mouse(int x, int y, int d, uint f) { I i = new I(); i.u.m.x = x; i.u.m.y = y; i.u.m.d = unchecked((uint)d); i.u.m.f = f; Send(i); }
  static void Key(int v, int s, uint f) { I i = new I(); i.t = 1; i.u.k.v = (ushort)v; i.u.k.s = (ushort)s; i.u.k.f = f; Send(i); }
  static uint Ext(int v) { return (v >= 0x21 && v <= 0x28) || v == 0x2e || v == 0x5b || (v >= 0xad && v <= 0xb3) ? 1u : 0u; }
  public static void Run() {
    Console.Out.WriteLine("ready"); Console.Out.Flush();
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      try {
        string[] p = line.Split(' ');
        if (p[0] == "m") Mouse(int.Parse(p[1]), int.Parse(p[2]), 0, 1);
        else if (p[0] == "w") Mouse(0, 0, int.Parse(p[1]), 0x800);
        else if (p[0] == "b") Mouse(0, 0, 0, uint.Parse(p[1]));
        else if (p[0] == "k") {
          int[] keys = Array.ConvertAll(p[1].Split(','), int.Parse);
          foreach (int v in keys) Key(v, 0, Ext(v));
          Thread.Sleep(12);
          for (int n = keys.Length - 1; n >= 0; n--) Key(keys[n], 0, Ext(keys[n]) | 2);
        }
        else if (p[0] == "t") foreach (char c in Encoding.UTF8.GetString(Convert.FromBase64String(p[1]))) {
          if (c == '\\n') { Key(13, 0, 0); Key(13, 0, 2); } else { Key(0, c, 4); Key(0, c, 6); }
        }
      } catch (Exception) { }
    }
  }
}
'@
[R]::Run()`

const KEYS: Record<string, number> = { ctrl: 0x11, alt: 0x12, shift: 0x10, win: 0x5b, enter: 13, tab: 9, escape: 27, space: 32, backspace: 8, delete: 0x2e, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, left: 0x25, up: 0x26, right: 0x27, down: 0x28 }
const HELD = new Set([0x10, 0x11, 0x12, 0x5b])
/** "alt+tab" as key codes, or null. */
export function remoteKeys(text: string): number[] | null {
  const codes = text.split('+').map((k) => /^[a-z0-9]$/.test(k) ? k.toUpperCase().charCodeAt(0) : /^f([1-9]|1[0-2])$/.test(k) ? 0x6f + Number(k.slice(1)) : Object.hasOwn(KEYS, k) ? KEYS[k] : undefined)
  if (codes.length > 4 || codes.some((c) => c === undefined)) return null
  // Only the last key may be an ordinary one. The Windows key also counts on its own.
  return (codes as number[]).slice(0, -1).every((c) => HELD.has(c)) ? codes as number[] : null
}

const step = z.number().int().min(-4000).max(4000)
const eventSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('move'), x: step, y: step }),
  z.object({ do: z.literal('scroll'), y: step }),
  z.object({ do: z.literal('click'), button: z.enum(['left', 'right']), double: z.boolean().optional() }),
  z.object({ do: z.literal('hold'), on: z.boolean() }),
  z.object({ do: z.literal('type'), text: z.string().min(1).max(500) }),
  z.object({ do: z.literal('keys'), keys: z.string().max(40).refine((k) => remoteKeys(k) !== null) })
])
export type RemoteEvent = z.infer<typeof eventSchema>
export const remoteSchema = z.object({ events: z.array(eventSchema).max(80), end: z.boolean().optional() })

const BUTTON = { left: [2, 4], right: [8, 16] } as const
/** What the helper is told for one event. */
export function lines(e: RemoteEvent): string[] {
  switch (e.do) {
    case 'move': return [`m ${e.x} ${e.y}`]
    case 'scroll': return [`w ${e.y}`]
    case 'click': { const once = BUTTON[e.button].map((f) => `b ${f}`); return e.double ? [...once, ...once] : once }
    case 'hold': return [`b ${e.on ? 2 : 4}`]
    case 'type': return [`t ${Buffer.from(e.text.replace(/\r\n?/g, '\n').replace(/[\0-\x08\x0b-\x1f\x7f]/g, '')).toString('base64')}`]
    case 'keys': return [`k ${remoteKeys(e.keys)!.join(',')}`]
  }
}

const IDLE_MS = 90_000
/** The paired iPhone as a touchpad and keyboard. The helper runs only while it is in use. */
export class Remote {
  private helper: ChildProcessWithoutNullStreams | null = null
  private ready: Promise<void> | null = null
  private idle: NodeJS.Timeout | undefined
  private letGo: NodeJS.Timeout | undefined
  /** `started` tells the user at the computer that someone is steering it. */
  constructor(private readonly started: () => void, private readonly open: () => ChildProcessWithoutNullStreams = () => powershellLive(SCRIPT)) {}

  async handle(input: unknown): Promise<{ ok: true }> {
    const { events, end } = remoteSchema.parse(input)
    if (end) { this.stop(); return { ok: true } }
    await this.start()
    const helper = this.helper
    if (!helper) throw new Error('The remote control was stopped.')
    clearTimeout(this.idle)
    this.idle = setTimeout(() => this.stop(), IDLE_MS)
    for (const event of events) {
      for (const line of lines(event)) helper.stdin.write(`${line}\n`)
      // If the connection breaks during a drag, the button must not stay pressed.
      clearTimeout(this.letGo)
      if (event.do === 'hold') this.held = event.on
      if (this.held) this.letGo = setTimeout(() => { this.held = false; this.helper?.stdin.write('b 4\n') }, 6000)
    }
    return { ok: true }
  }
  private held = false

  private start(): Promise<void> {
    if (this.ready) return this.ready
    this.ready = new Promise<void>((done, fail) => {
      const helper = this.open()
      this.helper = helper
      const gone = (reason: string) => { clearTimeout(slow); if (this.helper === helper) { this.helper = null; this.ready = null } fail(new Error(reason)) }
      const slow = setTimeout(() => { helper.kill(); gone('The remote control did not start in time. Please try again.') }, 20_000)
      helper.stdin.on('error', () => {})
      helper.on('error', () => gone('The remote control could not be started.'))
      helper.on('exit', () => gone('The remote control has ended.'))
      helper.stdout.once('data', () => { clearTimeout(slow); this.started(); done() })
    })
    this.ready.catch(() => {})
    return this.ready
  }
  stop(): void {
    clearTimeout(this.idle)
    clearTimeout(this.letGo)
    const helper = this.helper
    if (this.held) helper?.stdin.write('b 4\n')
    this.held = false
    this.helper = null
    this.ready = null
    // It ends by itself when nothing more can come.
    helper?.stdin.end()
    if (helper) setTimeout(() => helper.kill(), 2000).unref?.()
  }
  static readonly possible = isWindows
}
