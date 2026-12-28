import { join } from 'node:path'
import { app, BrowserWindow, screen, session, type Rectangle } from 'electron'
import { APP_ORIGIN, DEV_CSP, DEV_URL, iconPath } from './files'
import { JsonFile } from './store'

interface Placement { bounds?: Rectangle; maximized?: boolean; fullscreen?: boolean }

const pageUrl = DEV_URL ?? `${APP_ORIGIN}/index.html`
export const isOwnPage = (url: string): boolean => {
  try { return new URL(url).href.split(/[?#]/)[0] === new URL(pageUrl).href.split(/[?#]/)[0] } catch { return false }
}

/** The hidden window that may film the screen, and nothing else may. 0 means none. */
export const filming = { id: 0 }

export function secureSession(): void {
  const s = session.defaultSession
  const allowed = (permission: string, url: string, audioOnly: boolean) => {
    if (!url.startsWith(DEV_URL ? new URL(DEV_URL).origin : APP_ORIGIN)) return false
    return (permission === 'media' && audioOnly) || permission === 'speaker-selection'
  }
  s.setPermissionRequestHandler((contents, permission, done, details) => {
    const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : []
    if (filming.id && contents.id === filming.id) { done(permission === 'display-capture' && !types.includes('audio')); return }
    done(allowed(permission, contents.getURL(), !types.includes('video')))
  })
  s.setPermissionCheckHandler((contents, permission, origin, details) => filming.id && contents?.id === filming.id ? permission === 'media' && details.mediaType !== 'audio' : allowed(permission, origin, details.mediaType !== 'video'))
  if (DEV_URL)
    s.webRequest.onHeadersReceived({ urls: [`${new URL(DEV_URL).origin}/*`] }, (details, done) =>
      done({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [DEV_CSP] } }))
}

const ORB = 208
/** How the window was before it became the small orb. Null while it has its full size. */
let before: { bounds: Rectangle; maximized: boolean; fullscreen: boolean } | null = null
let orbAt: { x: number; y: number } | null = null

export const isMini = (): boolean => before !== null
/** Turns the window into a small orb above all others, or back. */
export async function setMini(win: BrowserWindow, on: boolean): Promise<void> {
  if (on === isMini()) return
  if (on) {
    before = { bounds: win.getNormalBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() }
    if (before.fullscreen) {
      const left = new Promise<void>((done) => { win.once('leave-full-screen', () => done()); setTimeout(done, 1500) })
      win.setFullScreen(false)
      await left
    }
    if (win.isMaximized()) win.unmaximize()
    const { workArea: w } = screen.getDisplayMatching(before.bounds)
    const inside = orbAt && screen.getAllDisplays().some(({ workArea: a }) => orbAt!.x >= a.x - 20 && orbAt!.x < a.x + a.width - 60 && orbAt!.y >= a.y - 10 && orbAt!.y < a.y + a.height - 60)
    win.setMinimumSize(ORB, ORB)
    win.setBounds({ ...(inside ? orbAt! : { x: w.x + w.width - ORB - 20, y: w.y + w.height - ORB - 20 }), width: ORB, height: ORB })
    win.setResizable(false)
    win.setMaximizable(false)
    win.setAlwaysOnTop(true, 'floating')
    return
  }
  const { bounds, maximized, fullscreen } = before!
  const [x, y] = win.getPosition()
  orbAt = { x: x!, y: y! }
  win.setAlwaysOnTop(false)
  win.setResizable(true)
  win.setMaximizable(true)
  win.setMinimumSize(480, 270)
  win.setBounds(bounds)
  // With a scaled display the frame can add a pixel or two, which would add up over time.
  const got = win.getBounds()
  if (got.width !== bounds.width || got.height !== bounds.height) win.setBounds({ ...bounds, width: 2 * bounds.width - got.width, height: 2 * bounds.height - got.height })
  if (maximized) win.maximize()
  if (fullscreen) win.setFullScreen(true)
  before = null
}

export function createWindow(): BrowserWindow {
  const file = new JsonFile<Placement>(join(app.getPath('userData'), 'window.json'), {})
  const saved = file.get()
  const area = screen.getPrimaryDisplay().workAreaSize
  const width = Math.min(1376, Math.round(area.width * 0.85))
  const b = saved.bounds
  // Ignore a saved position that is no longer on any screen.
  const visible = b && screen.getAllDisplays().some(({ workArea: w }) => b.x < w.x + w.width - 80 && b.x + b.width > w.x + 80 && b.y >= w.y - 10 && b.y < w.y + w.height - 60)
  const win = new BrowserWindow({
    ...(visible ? b : { width, height: Math.round(width * 482 / 860) }),
    minWidth: 480, minHeight: 270,
    frame: false, show: false, backgroundColor: '#01060d', title: 'JARVIS', icon: iconPath(),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      // The wake word has to work from the tray. Drawing is slowed down by the page itself.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      devTools: !app.isPackaged
    }
  })
  if (saved.maximized) win.maximize()
  if (saved.fullscreen) win.setFullScreen(true)

  // The small orb has its own size and place, which must not replace those of the window.
  let timer: NodeJS.Timeout | undefined
  const save = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (!win.isDestroyed() && !win.isMinimized() && !before) file.set({ bounds: win.getNormalBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() })
    }, 400)
  }
  for (const event of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'] as const) win.on(event as 'resize', save)

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => { if (!isOwnPage(event.url)) event.preventDefault() })
  win.webContents.on('will-redirect', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  win.webContents.on('will-frame-navigate', (event) => { if (!isOwnPage(event.url)) event.preventDefault() })
  void win.loadURL(pageUrl)
  return win
}
