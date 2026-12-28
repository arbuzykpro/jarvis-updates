import type { EyeApi } from '../../preload/eye'
import type { View } from '../../shared/watch'

/** The hidden page that films the screen. It keeps nothing and shows nothing. */
const { eye } = window as unknown as { eye: EyeApi }
const video = document.createElement('video')
video.muted = true
const canvas = document.createElement('canvas')
const pen = canvas.getContext('2d', { alpha: false })!
let view: View = { fps: 1, width: 960, quality: 0.6 }
let stream: MediaStream | null = null
let turn = 0
let timer = 0

async function film(source: string, maxWidth: number, maxHeight: number): Promise<void> {
  const mine = ++turn
  for (const track of stream?.getTracks() ?? []) track.stop()
  stream = null
  try {
    const next = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: source, maxWidth, maxHeight, maxFrameRate: 10 } } as MediaTrackConstraints })
    if (mine !== turn) { for (const track of next.getTracks()) track.stop(); return }
    stream = next
    next.getVideoTracks()[0]!.addEventListener('ended', () => { if (stream === next) { stream = null; eye.lost() } })
    video.srcObject = next
    await video.play()
  } catch (error) {
    console.error(String(error))
    if (mine === turn) eye.lost()
  }
}
async function shoot(): Promise<void> {
  const began = performance.now()
  if (stream && video.videoWidth) {
    const scale = Math.min(1, view.width / video.videoWidth)
    const width = Math.round(video.videoWidth * scale), height = Math.round(video.videoHeight * scale)
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; pen.imageSmoothingQuality = 'high' }
    pen.drawImage(video, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', view.quality))
    if (blob) eye.frame(new Uint8Array(await blob.arrayBuffer()))
  }
  clearTimeout(timer)
  timer = window.setTimeout(() => void shoot(), Math.max(20, 1000 / view.fps - (performance.now() - began)))
}
eye.onOrder((order) => {
  const faster = order.view.fps > view.fps
  view = order.view
  if ('source' in order) void film(order.source, order.width, order.height)
  if (faster && timer) { clearTimeout(timer); timer = window.setTimeout(() => void shoot(), 0) }
})
void shoot()
eye.ready()
