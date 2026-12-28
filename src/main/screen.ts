import { desktopCapturer, screen, type BrowserWindow } from 'electron'

const MAX_WIDTH = 1600

/** One picture of the screen the mouse is on, without JARVIS himself in it. It exists only in memory. */
export async function capture(win: BrowserWindow, hidden: () => boolean = () => false): Promise<Buffer> {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const { width, height } = display.size
  const scale = Math.min(1, MAX_WIDTH / width)
  win.setContentProtection(true)
  try {
    await new Promise((done) => setTimeout(done, 150))
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(width * scale), height: Math.round(height * scale) } })
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0]
    if (!source || source.thumbnail.isEmpty()) throw new Error('The screen could not be captured. The system may not allow it.')
    return source.thumbnail.toJPEG(80)
  } finally {
    if (!win.isDestroyed()) win.setContentProtection(hidden())
  }
}

/** Whether the user would see something that appears inside the window. */
export const inFront = (win: BrowserWindow): boolean => !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused()

/**
 * One picture for the paired iPhone. The user is told before it leaves this computer, and after it is taken,
 * so that the notification is not in it. `outside` is true when a notice inside the window could be missed.
 */
export async function captureForPhone(win: BrowserWindow, tell: (message: string, outside: boolean) => void, take = capture): Promise<Buffer> {
  const picture = await take(win)
  tell('Your iPhone just took one picture of this screen.', !inFront(win))
  return picture
}
