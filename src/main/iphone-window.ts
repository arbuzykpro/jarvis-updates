import { join } from 'node:path'
import { BrowserWindow, ipcMain, screen, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { MAX_POST, type IphoneTexts, type MirrorPart } from '../shared/mirror'
import { APP_ORIGIN, DEV_URL, iconPath } from './files'

const PAGE = `${DEV_URL ?? APP_ORIGIN}/iphone.html`
const postSchema = z.object({ kind: z.enum(['send', 'ask']), text: z.string().trim().min(1).max(MAX_POST) })
interface Options { texts(): IphoneTexts; theme(): Record<string, string>; /** It is ready, or was closed by the user. */ ready(): void; closed(): void; post(kind: 'send' | 'ask', text: string): string }

/** The iPhone's screen in a window of its own. */
export class IphoneWindow {
  private win: BrowserWindow | null = null
  private live = false
  private place: Electron.Rectangle | null = null
  constructor(private readonly o: Options) {
    const ours = (event: IpcMainEvent | IpcMainInvokeEvent) => this.win !== null && !this.win.isDestroyed() && event.sender === this.win.webContents && event.senderFrame === this.win.webContents.mainFrame
    ipcMain.on('iphone:ready', (event) => { if (ours(event)) { this.tell('iphone:start', { texts: o.texts(), theme: o.theme() }); this.tell('iphone:live', this.live); o.ready() } })
    ipcMain.on('iphone:whole', (event) => { if (ours(event)) o.ready() })
    ipcMain.on('iphone:top', (event, on: unknown) => { if (ours(event)) this.win!.setAlwaysOnTop(on === true, 'floating') })
    ipcMain.handle('iphone:post', (event, value: unknown) => {
      if (!ours(event)) throw new Error('Not allowed.')
      const read = postSchema.safeParse(value)
      if (!read.success) return 'There is nothing to send.'
      try { return o.post(read.data.kind, read.data.text) } catch (error) { return error instanceof Error ? error.message : 'That did not work.' }
    })
  }
  get open(): boolean { return this.win !== null }
  /** `quietly` leaves the keyboard where it is, so that a game goes on. */
  show(quietly = false): void {
    if (this.win) { if (this.win.isMinimized()) this.win.restore(); if (quietly) { this.win.showInactive(); this.win.moveTop() } else this.win.show(); return }
    const { workArea: a } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const height = Math.min(860, a.height - 60), width = Math.round((height - 130) / 2.16) + 24
    const win = this.win = new BrowserWindow({
      ...(this.place ?? { width, height, x: a.x + a.width - width - 30, y: a.y + Math.round((a.height - height) / 2) }),
      minWidth: 260, minHeight: 320, show: false, autoHideMenuBar: true, backgroundColor: '#02070c', title: this.o.texts().title, icon: iconPath(),
      webPreferences: { preload: join(import.meta.dirname, '../preload/iphone.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, devTools: false }
    })
    win.removeMenu()
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    win.webContents.on('will-redirect', (event) => event.preventDefault())
    win.webContents.on('will-attach-webview', (event) => event.preventDefault())
    win.on('page-title-updated', (event) => event.preventDefault())
    win.on('close', () => { this.place = win.getNormalBounds() })
    win.on('closed', () => { if (this.win === win) { this.win = null; this.o.closed() } })
    win.once('ready-to-show', () => { if (quietly) win.showInactive(); else win.show() })
    void win.loadURL(PAGE).catch((error: Error) => console.error('[iphone]', error.message))
  }
  close(): void { this.win?.close() }
  setLive(on: boolean): void { this.live = on; this.tell('iphone:live', on) }
  part(part: MirrorPart): void { this.tell('iphone:part', part) }
  private tell(name: string, value: unknown): void { if (this.win && !this.win.isDestroyed()) this.win.webContents.send(name, value) }
}

/** The colour of each theme. */
export const ACCENTS: Record<string, string> = { gold: '#ffc65c', emerald: '#5dffb0', violet: '#c39bff', aurora: '#5ff5d0', sunset: '#ff9f7a', crimson: '#ff7070', sakura: '#ffb3d4', nebula: '#ff8bf0', frost: '#d6ecff' }
