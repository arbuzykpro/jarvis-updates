import { BrowserWindow, session } from 'electron'
import { fileURLToPath } from 'node:url'
import { sep } from 'node:path'
import type { Seen } from './agents'

let count = 0
/** CSS that the browser accepts but cannot use, such as a percentage as a depth, makes no error anywhere. Then 3D things lie flat. */
const IGNORED = `(() => { const out = []; for (const sheet of document.styleSheets) { let rules = []; try { rules = [...sheet.cssRules] } catch {} for (const r of rules) { const t = r.style?.transform; if (!t || t === 'none' || !r.selectorText) continue; let el = null; try { el = document.querySelector(r.selectorText) } catch {} if (el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).transform === 'none' && !el.style.transform) out.push(r.selectorText + ' { transform: ' + t + ' }') } } return out.slice(0, 4) })()`

/**
 * Opens a page that the Coding Agent has built, in a hidden window that is cut off from everything:
 * no internet, no files outside the project, no permissions, no downloads, no other windows, and nothing is kept.
 */
export async function tryPage(page: string, folder: string, signal: AbortSignal, quick = false): Promise<Seen> {
  const faults: string[] = []
  const note = (text: string) => { const t = text.slice(0, 260); if (faults.length < 6 && !faults.includes(t)) faults.push(t) }
  const own = session.fromPartition(`tryout-${++count}`)
  own.setPermissionRequestHandler((_c, _p, answer) => answer(false))
  own.setPermissionCheckHandler(() => false)
  own.on('will-download', (event) => event.preventDefault())
  own.webRequest.onBeforeRequest(({ url }, answer) => {
    let ok = /^(?:data|blob|devtools):/.test(url)
    if (url.startsWith('file:')) { try { ok = `${fileURLToPath(url)}`.toLowerCase().startsWith((folder + sep).toLowerCase()) } catch { ok = false } }
    if (!ok) note(`It needs something that is not in the project: ${url.slice(0, 150)}`)
    answer({ cancel: !ok })
  })
  const win = new BrowserWindow({ show: false, width: 1100, height: 750, skipTaskbar: true, focusable: false, webPreferences: { session: own, offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, disableDialogs: true, backgroundThrottling: false } })
  const web = win.webContents
  const stop = () => { if (!win.isDestroyed()) win.destroy() }
  signal.addEventListener('abort', stop, { once: true })
  // A page that hangs must not hold up the agent.
  const late = setTimeout(stop, 15_000)
  try {
    web.setAudioMuted(true)
    web.setWindowOpenHandler(() => ({ action: 'deny' }))
    web.on('will-navigate', (event) => event.preventDefault())
    web.on('console-message', (event) => { if (event.level === 'error' && !/ERR_BLOCKED_BY_CLIENT/.test(event.message)) note(`${event.message} (line ${event.lineNumber})`) })
    web.on('did-fail-load', (_e, code, text, url, main) => { if (code !== -3 && !main && !/BLOCKED/.test(text)) note(`Missing: ${url.split('/').slice(-2).join('/')}`) })
    await web.loadFile(page)
    const wait = (ms: number) => new Promise((go) => setTimeout(go, ms))
    await wait(quick ? 700 : 1500)
    if (quick) return { faults: [], pictures: [(await web.capturePage()).resize({ width: 800 }).toJPEG(70)] }
    for (const css of await web.executeJavaScript(IGNORED) as string[]) note(`The browser cannot use this rule and ignores it, so nothing moves or gets depth there: ${css}`)
    const shoot = async () => (await web.capturePage()).resize({ width: 800 }).toJPEG(70)
    const pictures = [await shoot()]
    // Many games wait for a key or a click before they show anything.
    web.sendInputEvent({ type: 'mouseDown', x: 550, y: 375, button: 'left', clickCount: 1 }); web.sendInputEvent({ type: 'mouseUp', x: 550, y: 375, button: 'left', clickCount: 1 })
    for (const keyCode of ['Enter', 'Space', 'Right']) { web.sendInputEvent({ type: 'keyDown', keyCode }); web.sendInputEvent({ type: 'keyUp', keyCode }) }
    await wait(1200)
    pictures.push(await shoot())
    return { faults, pictures }
  } catch {
    if (signal.aborted) throw signal.reason
    return { faults: [...faults, 'The page did not open, or it hangs. Look for an endless loop.'], pictures: [] }
  } finally {
    clearTimeout(late)
    signal.removeEventListener('abort', stop)
    stop()
    void own.clearStorageData().catch(() => {})
  }
}
