import { isWindows, matchName, powershell } from './os'

/** Controls other programs' windows on Windows, through the same interface that screen readers use. */
export interface Win { handle: string; title: string; app: string; process: string; pid: number; minimized: boolean; elevated: boolean }

const NATIVE = `Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Threading;
public static class D {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern uint SendInput(uint n, I[] i, int size);
  [StructLayout(LayoutKind.Sequential)] struct M { public int x, y; public uint d, f, t; public IntPtr e; }
  [StructLayout(LayoutKind.Sequential)] struct K { public ushort v, s; public uint f, t; public IntPtr e; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public M m; [FieldOffset(0)] public K k; }
  [StructLayout(LayoutKind.Sequential)] struct I { public uint t; public U u; }
  static bool Send(I i) { return SendInput(1, new I[] { i }, Marshal.SizeOf(typeof(I))) == 1; }
  static bool Key(ushort v, ushort s, uint f) { I i = new I(); i.t = 1; i.u.k.v = v; i.u.k.s = s; i.u.k.f = f; return Send(i); }
  public static bool Char(char c) { bool a = Key(0, c, 4), b = Key(0, c, 6); return a && b; }
  static uint Ext(int v) { return (v >= 0x21 && v <= 0x28) || v == 0x2E ? 1u : 0u; }
  public static bool Press(int[] keys) {
    bool ok = true;
    foreach (int v in keys) ok &= Key((ushort)v, 0, Ext(v));
    Thread.Sleep(30);
    for (int n = keys.Length - 1; n >= 0; n--) ok &= Key((ushort)keys[n], 0, Ext(keys[n]) | 2);
    return ok;
  }
  public static bool Click() { I i = new I(); i.u.m.f = 2; bool a = Send(i); i.u.m.f = 4; bool b = Send(i); return a && b; }
  public static bool Double() { bool a = Click(); Thread.Sleep(70); return Click() && a; }
  public static bool Front(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    for (int n = 0; n < 6 && GetForegroundWindow() != h; n++) {
      uint p; uint other = GetWindowThreadProcessId(GetForegroundWindow(), out p), me = GetCurrentThreadId();
      if (n > 1) Key(0xE8, 0, 0); if (n > 1) Key(0xE8, 0, 2);
      AttachThreadInput(me, other, true); SetForegroundWindow(h); AttachThreadInput(me, other, false);
      Thread.Sleep(150);
    }
    return GetForegroundWindow() == h;
  }
}
'@
$A = [System.Windows.Automation.AutomationElement]
# Without these, the buttons and lists of older programs look like empty panes.
[void]$A::RootElement; try { [System.Windows.Automation.ClientSettings]::RegisterClientSideProviderAssembly([Reflection.Assembly]::Load('UIAutomationClientsideProviders, Version=4.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35').GetName()) } catch {}
`

const LIST = `${NATIVE}
$c = New-Object System.Windows.Automation.PropertyCondition($A::ProcessIdProperty, 0)
$all = $A::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, (New-Object System.Windows.Automation.NotCondition($c)))
$out = foreach ($w in $all) { try {
  $i = $w.Current; if (-not $i.Name -or -not $i.NativeWindowHandle -or $i.ClassName -in 'Shell_TrayWnd','Shell_SecondaryTrayWnd','Progman','WorkerW') { continue }
  $p = Get-Process -Id $i.ProcessId; $path = $null; try { $path = $p.MainModule.FileName } catch {}
  [pscustomobject]@{ handle=[string]$i.NativeWindowHandle; title=$i.Name; app=[string]$p.Description; process=$p.ProcessName; pid=$i.ProcessId; minimized=[D]::IsIconic([IntPtr]$i.NativeWindowHandle); elevated=(-not $path) }
} catch {} }
ConvertTo-Json -Compress @($out)`

/** Every action checks first that the window still belongs to the same program, and afterwards what came of it. */
const ACT = `${NATIVE}
$h = [IntPtr][long]$env:JARVIS_HANDLE; $q = $env:JARVIS_CONTROL
function Say($o) { ConvertTo-Json -Compress -Depth 4 $o; exit }
$owner = [uint32]0; [void][D]::GetWindowThreadProcessId($h, [ref]$owner)
if ($owner -ne [uint32]$env:JARVIS_PID) { Say @{ state='gone' } }
$do = $env:JARVIS_DO
if ($do -eq 'minimize') { [void][D]::ShowWindow($h, 6); Start-Sleep -Milliseconds 300; Say @{ state=$(if ([D]::IsIconic($h)) {'ok'} else {'failed'}) } }
if ($do -eq 'maximize') { [void][D]::ShowWindow($h, 3); Start-Sleep -Milliseconds 300; Say @{ state=$(if ([D]::IsZoomed($h)) {'ok'} else {'failed'}) } }
if ($do -eq 'restore') { $was = [D]::IsIconic($h); [void][D]::ShowWindow($h, 9); Start-Sleep -Milliseconds 300; Say @{ state=$(if ([D]::IsIconic($h) -or (-not $was -and [D]::IsZoomed($h))) {'failed'} else {'ok'}) } }
$front = [D]::Front($h)
if ($do -eq 'focus') { Say @{ state=$(if ($front) {'ok'} else {'failed'}) } }
if (-not $front) { Say @{ state='nofocus' } }
function Items {
  $r = New-Object System.Windows.Automation.CacheRequest
  foreach ($x in $A::NameProperty,$A::ControlTypeProperty,$A::IsEnabledProperty) { $r.Add($x) }
  $scope = $r.Activate()
  try { $found = $A::FromHandle($h).FindAll([System.Windows.Automation.TreeScope]::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::IsOffscreenProperty, $false))) } finally { $scope.Dispose() }
  $n = 0
  foreach ($e in $found) { if ($e.Cached.Name -and $n -lt 1500) { $n++; [pscustomobject]@{ e=$e; name=(($e.Cached.Name -replace '\\s+',' ').Trim()); type=($e.Cached.ControlType.ProgrammaticName -replace '^ControlType\\.',''); on=$e.Cached.IsEnabled } } }
}
function Find($types) {
  $list = @(Items | Where-Object { -not $types -or $_.type -in $types })
  $hit = @($list | Where-Object { $_.name -eq $q })
  if (-not $hit.Count) { $hit = @($list | Where-Object { $_.name.ToLower().Contains($q.ToLower()) }) }
  if ($hit.Count -gt 1) { $real = @($hit | Where-Object { $_.type -notin 'Text','Image','Group','Pane','Custom' }); if ($real.Count) { $hit = $real } }
  ,$hit
}
if ($do -eq 'read') {
  $items = @(Items); if ($items.Count -lt 8) { Start-Sleep -Milliseconds 1200; $items = @(Items) }
  Say @{ state='ok'; items=@($items | Select-Object -First 150 | ForEach-Object { "$($_.type): $($_.name.Substring(0, [Math]::Min(120, $_.name.Length)))$(if (-not $_.on) {' (disabled)'})" }) }
}
if ($do -eq 'click' -or ($do -eq 'type' -and $q)) {
  $hit = Find $(if ($do -eq 'type') { @('Edit','Document','ComboBox') } else { $null })
  if (-not $hit.Count) { Start-Sleep -Milliseconds 1200; $hit = Find $(if ($do -eq 'type') { @('Edit','Document','ComboBox') } else { $null }) }
  if (-not $hit.Count) { Say @{ state='missing'; items=@(Items | Where-Object { $_.on -and $_.type -notin 'Text','Image','Group','Pane','Custom','ToolBar','StatusBar' } | Select-Object -First 40 | ForEach-Object { $_.name.Substring(0, [Math]::Min(60, $_.name.Length)) }) } }
  $which = [int]$env:JARVIS_WHICH
  if ($hit.Count -gt 1 -and -not $which) { Say @{ state='several'; items=@($hit | Select-Object -First 12 | ForEach-Object { "$($_.type): $($_.name)" }) } }
  if ($which -gt $hit.Count) { Say @{ state='missing' } }
  $t = $hit[[Math]::Max(0, $which - 1)]
  if (-not $t.on) { Say @{ state='disabled'; name=$t.name } }
}
if ($do -eq 'click') {
  # Judged by the name on the control itself, because a request such as "all" can match "Delete all".
  if ($env:JARVIS_APPROVED) { if ($t.name -ne $env:JARVIS_APPROVED) { Say @{ state='changed'; name=$t.name } } }
  elseif (-not $env:JARVIS_RISKY -or $t.name -match $env:JARVIS_RISKY) { Say @{ state='ask'; name=$t.name } }
  $e = $t.e; $x = $null; $twice = $env:JARVIS_DOUBLE -eq '1'
  # Pressing an entry of a list can open it, so it is only selected unless a double click was asked for.
  if (-not $twice -and $t.type -in 'ListItem','TreeItem','DataItem','TabItem' -and $e.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$x)) { $x.Select() }
  elseif (-not $twice -and $e.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$x)) { $x.Invoke() }
  elseif (-not $twice -and $e.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$x)) { $x.Select() }
  elseif (-not $twice -and $e.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$x)) { $x.Toggle() }
  elseif (-not $twice -and $e.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$x)) { if ($x.Current.ExpandCollapseState -eq 'Collapsed') { $x.Expand() } else { $x.Collapse() } }
  else {
    $pt = New-Object System.Windows.Point; if (-not $e.TryGetClickablePoint([ref]$pt)) { Say @{ state='failed' } }
    [void][D]::SetCursorPos([int]$pt.X, [int]$pt.Y); Start-Sleep -Milliseconds 60; if (-not $(if ($twice) { [D]::Double() } else { [D]::Click() })) { Say @{ state='failed' } }
  }
  Say @{ state='ok'; name=$t.name }
}
if ($do -eq 'type') {
  if ($t) { try { $t.e.SetFocus() } catch { Say @{ state='failed' } }; Start-Sleep -Milliseconds 150 }
  $f = $A::FocusedElement
  function Value { try { $v = $null; if ($f.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$v)) { return [string]$v.Current.Value }; if ($f.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$v)) { return $v.DocumentRange.GetText(100000) } } catch {}; return $null }
  $before = Value
  foreach ($c in $env:JARVIS_TEXT.ToCharArray()) {
    if ([D]::GetForegroundWindow() -ne $h) { Say @{ state='interrupted' } }
    if (-not $(if ($c -eq [char]10) { [D]::Press([int[]]@(13)) } else { [D]::Char($c) })) { Say @{ state='failed' } }
    Start-Sleep -Milliseconds 4
  }
  if ($env:JARVIS_ENTER -eq '1') { Start-Sleep -Milliseconds 100; [void][D]::Press([int[]]@(13)); Say @{ state='ok'; seen=$null } }
  Start-Sleep -Milliseconds 300; $after = Value
  Say @{ state='ok'; seen=$(if ($null -eq $after) { $null } else { $after -ne $before }) }
}
if ($do -eq 'keys') { Say @{ state=$(if ([D]::Press([int[]]($env:JARVIS_KEYS -split ','))) {'ok'} else {'failed'}) } }`

export type Action = 'focus' | 'minimize' | 'maximize' | 'restore' | 'read' | 'click' | 'type' | 'keys'
interface Details { control?: string; which?: number; double?: boolean; approved?: string; text?: string; enter?: boolean; keys?: number[] }
interface Outcome { state: string; name?: string; items?: string[] | string; seen?: boolean | null }

/** Whatever is typed here would run as a command, so JARVIS never writes into these. */
const SHELLS = /^(?:cmd|powershell|powershell_ise|pwsh|windowsterminal|wt|conhost|openconsole|mintty|bash|wsl|ubuntu|putty|regedit|mmc|alacritty|wezterm.*|kitty|tabby|hyper)$/i

export async function listWindows(): Promise<Win[]> {
  if (!isWindows) throw new Error('Controlling the computer only works on Windows')
  const all = JSON.parse(await powershell(LIST, {}, 25_000) || '[]') as (Win | null)[]
  return all.filter((w): w is Win => !!w && w.pid !== process.pid)
}

export function chooseWindow(all: Win[], name: string): Win | null {
  const items = all.flatMap((w) => [{ name: w.app, w }, { name: w.title, w }, { name: w.process, w }])
  return matchName(items, name)?.w ?? null
}

/** The window in front of all others, apart from JARVIS himself. Windows lists them from front to back. */
export const frontWindow = (all: Win[]): Win | null => all.find((w) => !w.minimized && !/overlay|input experience/i.test(`${w.title} ${w.app}`)) ?? null

/** A program that was opened a moment ago may still be drawing its window. */
export async function findWindow(name?: string): Promise<Win> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((done) => setTimeout(done, 1000))
    const all = await listWindows()
    const found = name ? chooseWindow(all, name) : frontWindow(all)
    if (found) return found
  }
  throw new Error(name ? `I can't find an open window called ${name}` : 'No other window is open')
}

export function assertAllowed(w: Win, action: Action): void {
  if (w.elevated) throw new Error(`I can't control ${w.app || w.title}, because it runs as administrator`)
  if (['click', 'type', 'keys'].includes(action) && SHELLS.test(w.process)) throw new Error(`I don't type or click in ${w.app || w.title}, because that could run commands`)
}

/** Turns what the script saw into an answer. Everything that did not work is an error. */
export function readOutcome(o: Outcome, w: Win, control = ''): Outcome {
  const items = o.items === undefined ? undefined : [o.items].flat()
  const program = w.app || w.title
  switch (o.state) {
    case 'ok':
      if (o.seen === false) throw new Error(`I typed, but nothing appeared in ${program}. A text field probably has to be selected first`)
      return { ...o, items }
    case 'ask': return o
    case 'changed': throw new Error(`"${control}" in ${program} now belongs to something else, "${o.name}", so I did not click`)
    case 'several': throw new Error(`Several things in ${program} match "${control}": ${items!.join('; ')}. Give the exact name, or its number with "which"`)
    case 'missing': throw new Error(`I can't find "${control}" in ${program}${items?.length ? `. What can be clicked there: ${items.join('; ')}` : ''}`)
    case 'disabled': throw new Error(`"${o.name}" in ${program} is greyed out. Something may have to be selected first, or it is already running`)
    case 'gone': throw new Error(`The window of ${program} has closed`)
    case 'nofocus': throw new Error(`Windows did not let me bring ${program} to the front, so I did nothing`)
    case 'interrupted': throw new Error(`Another window came to the front, so I stopped typing halfway`)
    default: throw new Error(`That did not work in ${program}`)
  }
}

export async function act(w: Win, action: Action, d: Details = {}): Promise<Outcome> {
  assertAllowed(w, action)
  const raw = await powershell(ACT, {
    JARVIS_HANDLE: w.handle, JARVIS_PID: String(w.pid), JARVIS_DO: action, JARVIS_CONTROL: d.control ?? '', JARVIS_WHICH: String(d.which ?? 0), JARVIS_DOUBLE: d.double ? '1' : '', JARVIS_APPROVED: d.approved ?? '', JARVIS_RISKY: RISKY.source,
    JARVIS_TEXT: (d.text ?? '').replace(/\r\n?/g, '\n'), JARVIS_ENTER: d.enter ? '1' : '', JARVIS_KEYS: (d.keys ?? []).join(',')
  }, 40_000)
  return readOutcome(JSON.parse(raw) as Outcome, w, d.control)
}

const KEYS: Record<string, number> = { ctrl: 0x11, alt: 0x12, shift: 0x10, enter: 13, tab: 9, escape: 27, esc: 27, space: 32, backspace: 8, delete: 0x2e, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, left: 0x25, up: 0x26, right: 0x27, down: 0x28 }
/** Reads "ctrl+shift+t". The Windows key is left out on purpose, because it reaches outside the chosen window. */
export function parseKeys(text: string): number[] {
  const codes = text.toLowerCase().replace(/\s+/g, '').split('+').map((k) => /^[a-z0-9]$/.test(k) ? k.toUpperCase().charCodeAt(0) : /^f([1-9]|1[0-2])$/.test(k) ? 0x6f + Number(k.slice(1)) : KEYS[k])
  const plain = codes.filter((c) => c === undefined || c < 0x10 || c > 0x12)
  if (codes.some((c) => c === undefined) || plain.length !== 1 || codes.at(-1) !== plain[0]) throw new Error(`I can't press "${text}"`)
  return codes as number[]
}
/** Keys that can send, delete or close something. */
export const riskyKeys = (codes: number[]): boolean => codes.includes(13) || codes.includes(0x2e) || (codes.includes(0x12) && codes.includes(0x73))
/** Controls that can send, spend or destroy, in English, Russian and Ukrainian. The Windows script uses the same pattern. */
const RISKY = /\bkill\b|end task|delet|remov|eras|format|uninstall|reset|discard|don.?t save|send|submit|post|publish|share|buy|pay|purchas|order|checkout|subscrib|confirm|accept|agree|allow|sign out|log ?out|shut ?down|restart|overwrit|replac|clear|empty|удал|очист|сброс|отправ|опублик|куп|оплат|заказ|подтверд|принять|соглас|разреш|выйти|не сохран|замен|видал|очист|скин|надісл|опубл|придб|сплат|замов|підтверд|прийня|погод|дозвол|вийти|не збер|замін/i
export const riskyControl = (name: string): boolean => RISKY.test(name)
