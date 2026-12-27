import { desktopCapturer, screen, type BrowserWindow } from 'electron'

const MAX_WIDTH = 1600

/** One picture of the screen the mouse is on, without JARVIS himself in it. It exists only in memory. */
export async function capture(win: BrowserWindow): Promise<Buffer> {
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
    if (!win.isDestroyed()) win.setContentProtection(false)
  }
}
