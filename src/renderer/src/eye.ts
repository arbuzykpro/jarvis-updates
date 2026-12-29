import type { EyeApi } from '../../preload/eye'
import type { View } from '../../shared/watch'

/** The hidden page that films the screen. It keeps nothing and shows nothing. */
const { eye } = window as unknown as { eye: EyeApi }
/** The newest picture of the film. It comes only when something on the screen has changed. */
let newest: VideoFrame | null = null
let changed = false
// The other kind of canvas packs its pictures only when the page is idle.
const canvas = new OffscreenCanvas(16, 16)
const pen = canvas.getContext('2d', { alpha: false })!
let view: View = { fps: 1, width: 960, quality: 0.6 }
let stream: MediaStream | null = null
let turn = 0
let timer = 0
/** When the next picture may be taken. */
let due = Infinity

async function film(source: string, maxWidth: number, maxHeight: number): Promise<void> {
  const mine = ++turn
  for (const track of stream?.getTracks() ?? []) track.stop()
  stream = null
  try {
    const next = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: source, maxWidth, maxHeight, maxFrameRate: 30 } } as MediaTrackConstraints })
    if (mine !== turn) { for (const track of next.getTracks()) track.stop(); return }
    stream = next
    next.getVideoTracks()[0]!.addEventListener('ended', () => { if (stream === next) { stream = null; eye.lost() } })
    void read(next.getVideoTracks()[0]!, mine)
  } catch (error) {
    console.error(String(error))
    if (mine === turn) eye.lost()
  }
}
/** Takes the pictures straight from the film, so nothing has to be drawn in a window nobody sees. */
async function read(track: MediaStreamTrack, mine: number): Promise<void> {
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    if (mine !== turn) { value.close(); void reader.cancel(); return }
    newest?.close()
    newest = value
    changed = true
    // At rest there is no need to wait for the next turn.
    if (due <= performance.now() && timer) { clearTimeout(timer); timer = 0; void shoot() }
  }
}
async function shoot(): Promise<void> {
  const began = performance.now()
  due = Infinity
  if (stream && newest && changed) {
    changed = false
    const scale = Math.min(1, view.width / newest.displayWidth)
    const width = Math.round(newest.displayWidth * scale), height = Math.round(newest.displayHeight * scale)
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; pen.imageSmoothingQuality = 'high' }
    pen.drawImage(newest, 0, 0, width, height)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: view.quality }).catch(() => null)
    if (blob) eye.frame(new Uint8Array(await blob.arrayBuffer()))
  }
  clearTimeout(timer)
  const rest = Math.max(1, 1000 / view.fps - (performance.now() - began))
  due = performance.now() + rest
  timer = window.setTimeout(() => void shoot(), rest)
}
eye.onOrder((order) => {
  const faster = order.view.fps > view.fps
  if (order.view.width !== view.width) changed = true
  view = order.view
  if ('source' in order) void film(order.source, order.width, order.height)
  if (faster && timer) { clearTimeout(timer); timer = window.setTimeout(() => void shoot(), 0) }
})
void shoot()
eye.ready()
