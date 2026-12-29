import { join } from 'node:path'
import { BrowserWindow, desktopCapturer, ipcMain, screen, type IpcMainEvent } from 'electron'
import type { EyeOrder, View } from '../shared/watch'
import type { Camera } from './eye'
import { APP_ORIGIN, DEV_URL } from './files'
import { powershell } from './os'
import type { Where } from './video'
import { filming } from './window'

const PAGE = `${DEV_URL ?? APP_ORIGIN}/eye.html`
const MAX_WIDTH = 1600
const MAX_BYTES = 3_000_000

/** Films the screen the mouse is on, in a hidden window of its own that exists only meanwhile. */
export class ScreenCamera implements Camera {
  private win: BrowserWindow | null = null
  private at: View | null = null
  private display = 0
  private follow: NodeJS.Timeout | undefined
  private frame: (jpeg: Buffer) => void = () => {}

  constructor() {
    const ours = (event: IpcMainEvent) => this.win !== null && !this.win.isDestroyed() && event.sender === this.win.webContents && event.senderFrame === this.win.webContents.mainFrame
    ipcMain.on('eye:ready', (event) => { if (ours(event)) void this.point() })
    // The film ended, for example because a screen was unplugged.
    ipcMain.on('eye:lost', (event) => { if (ours(event)) this.display = 0 })
    ipcMain.on('eye:frame', (event, data: unknown) => { if (ours(event) && data instanceof Uint8Array && data.length > 100 && data.length < MAX_BYTES) this.frame(Buffer.from(data)) })
  }

  start(view: View, frame: (jpeg: Buffer) => void): void {
    this.stop()
    this.at = view
    this.frame = frame
    const win = this.win = new BrowserWindow({
      show: false, width: 200, height: 120, skipTaskbar: true, focusable: false, title: 'JARVIS',
      webPreferences: { preload: join(import.meta.dirname, '../preload/eye.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, backgroundThrottling: false, devTools: false }
    })
    filming.id = win.webContents.id
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    win.webContents.on('will-redirect', (event) => event.preventDefault())
    win.webContents.on('render-process-gone', () => { if (this.win === win && this.at) this.start(this.at, this.frame) })
    void win.loadURL(PAGE).catch((error: Error) => console.error('[eye]', error.message))
    this.follow = setInterval(() => { if (this.display !== here().id) void this.point() }, 1000)
  }
  view(view: View): void { this.at = view; this.tell({ view }) }
  stop(): void {
    clearInterval(this.follow)
    const win = this.win
    this.win = null
    this.at = null
    this.display = 0
    filming.id = 0
    if (win && !win.isDestroyed()) win.destroy()
  }
  private tell(order: EyeOrder): void { if (this.win && !this.win.isDestroyed()) this.win.webContents.send('eye:order', order) }
  /** Films the screen the mouse is on now. */
  private async point(): Promise<void> {
    const display = here()
    const win = this.win
    this.display = display.id
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0]
      if (!source || !this.at || this.win !== win) return
      const width = display.size.width * display.scaleFactor
      const scale = Math.min(1, MAX_WIDTH / width)
      this.tell({ source: source.id, width: Math.round(width * scale), height: Math.round(display.size.height * display.scaleFactor * scale), view: this.at })
    } catch (error) { this.display = 0; console.error('[eye]', (error as Error).message) }
  }
}
const here = () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint())

let handle = { display: 0, source: '' }
/** The screen the mouse is on, for filming it as video. */
export async function filmed(): Promise<Where> {
  const display = here()
  const px = (n: number) => Math.round(n * display.scaleFactor)
  const id = `${display.id} ${display.size.width} ${display.size.height} ${display.scaleFactor}`
  // With several screens only Windows can say for certain which one it is.
  if (screen.getAllDisplays().length === 1) handle = { display: display.id, source: 'monitor_idx=0' }
  else if (handle.display !== display.id || handle.source === 'monitor_idx=0') handle = { display: display.id, source: `hmonitor=${(await powershell(MONITOR)).replace(/\D/g, '') || '0'}` }
  return { id, width: px(display.size.width), height: px(display.size.height), source: handle.source }
}
const MONITOR = `Add-Type -Namespace J -Name M -MemberDefinition '[DllImport("user32.dll")] public static extern bool GetCursorPos(out long p); [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(long p, uint f);'; $p = 0L; [void][J.M]::GetCursorPos([ref]$p); [J.M]::MonitorFromPoint($p, 2).ToInt64()`

/** Where the mouse is on its screen, from 0 to 1. */
export function mouse(): { x: number; y: number } {
  const p = screen.getCursorScreenPoint()
  const { bounds: b } = screen.getDisplayNearestPoint(p)
  const part = (n: number) => Math.round(1000 * Math.max(0, Math.min(1, n))) / 1000
  return { x: part((p.x - b.x) / b.width), y: part((p.y - b.y) / b.height) }
}
