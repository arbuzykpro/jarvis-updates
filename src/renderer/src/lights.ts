import type { HudData } from '../../shared/types'
import { HEIGHT, WIDTH } from './hud'
import { tint } from './theme'

interface Box { x: number; y: number; w: number; h: number; r: number; panel: boolean }
interface Frame { viewing: boolean; stars: HudData['stars']; busy: boolean[]; time: number; sweep: number; glow: number; level: number; boot: number }

const wave = (x: number, y: number, w: number, h: number, bars: number, color: string, shape: (t: number) => number) => ({ x, y, w, h, bars, color, shape })
const diamond = (t: number) => Math.max(0.06, 1 - Math.abs(t * 2 - 1) * 1.35)
const fade = (t: number) => 0.95 - 0.68 * Math.min(1, t * 1.5) + 0.1 * Math.sin(t * 23)
const swell = (t: number) => 0.35 + 0.65 * Math.exp(-(((t - 0.3) / 0.26) ** 2))
const WAVES = [
  wave(29.5, 314, 80, 7.2, 42, '53 198 218', fade), wave(376, 461, 18, 8, 15, '53 198 218', diamond), wave(505, 461, 18, 8, 15, '53 198 218', diamond),
  wave(214, 249, 38, 7.4, 26, '31 159 132', swell), wave(331, 249, 37, 6.8, 25, '31 143 168', swell), wave(449, 249, 34, 6, 26, '90 58 154', swell), wave(214, 286.5, 36, 7.4, 25, '154 114 40', swell)
]
const STARS: [number, number, number][] = [[346.5, 378, 1.5], [351.5, 367, 0.9], [358.5, 368.5, 1.1], [361.5, 370, 0.8], [368, 359, 1.1], [374.8, 358, 1.1], [378, 363.7, 0.8], [388.3, 365.2, 1.1], [406, 356, 1], [417.8, 363.7, 1.3], [422.5, 379.3, 1.1], [439.3, 374.3, 1], [438.2, 379, 1.1], [376.3, 376.2, 0.9], [373.2, 381.7, 1.2], [370, 382.2, 1.3], [367.2, 383.4, 1]]
const LINKS: [number, number][] = [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12], [13, 14], [14, 15], [15, 16]]
const SPARK: [number, number][] = [[297, 292.5], [306, 296], [315, 295.5], [320, 295.4], [329.5, 294.4], [343.5, 293.5], [352.7, 292.6]]

/** Everything drawn on the flat canvas above the interface: running edge light, waveforms, dots and stars. */
export class Lights {
  private readonly g: CanvasRenderingContext2D
  private boxes: Box[] = []
  private scale = 1
  constructor(private readonly canvas: HTMLCanvasElement, private readonly root: HTMLElement) { this.g = canvas.getContext('2d')! }

  resize(scale: number): void {
    this.canvas.width = Math.round(WIDTH * scale)
    this.canvas.height = Math.round(HEIGHT * scale)
    this.scale = scale
    this.boxes = [...this.root.querySelectorAll<HTMLElement>(':scope > .panel:not(#view), :scope > .frame')].map((n) => ({ x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth, h: n.offsetHeight, r: 5, panel: n.classList.contains('panel') }))
  }

  draw({ viewing, stars, busy, time, sweep, glow, level, boot }: Frame): void {
    const { g } = this
    // Set every time, because a graphics reset also resets the canvas.
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0)
    g.clearRect(0, 0, WIDTH, HEIGHT)
    if (boot <= 0) return
    g.globalAlpha = boot
    g.lineCap = 'butt'
    this.boxes.forEach((b, i) => (!viewing || !b.panel) && this.run(b, sweep * 0.55 + i * 0.381, 0.09, 0.85, 0.4 + glow * 0.7))
    const bar = { x: 365.8, y: 447.8, w: 194.4, h: 27, r: 13.5, panel: false }
    this.run(bar, sweep * 1.1, 0.14, 1.6, 0.8 + level)
    this.run(bar, sweep * 1.1 + 0.5, 0.14, 1.6, 0.8 + level)

    for (const [n, w] of WAVES.entries()) {
      if (viewing && n > 2) break
      const step = w.w / w.bars
      // The four agent waveforms move only while their agent works.
      const power = n > 2 ? (busy[n - 3] ? 0.9 : 0) : level
      const calm = n > 2 && !busy[n - 3]
      g.fillStyle = `rgb(${tint(w.color)})`
      for (let i = 0; i < w.bars; i++) {
        const jitter = 0.5 + 0.5 * Math.sin(i * 2.4 + n * 5 + time * (calm ? 0 : 2.2 + 7 * power) + Math.sin(i * 1.3 + (calm ? 0 : time * 1.4)) * 2)
        const size = w.h * w.shape(i / (w.bars - 1)) * (0.62 + 0.4 * jitter * (calm ? 0.5 : 0.5 + glow) + power * (0.4 + jitter))
        g.fillRect(w.x + i * step, w.y - Math.min(w.h * 1.35, size), step * 0.62, Math.min(w.h * 1.35, size) * 2)
      }
    }
    g.fillStyle = `rgb(${tint('42 128 150')})`
    for (const [x, w] of [[395, 28], [522, 27]] as const) g.fillRect(x, 460.7, w, 0.6)

    for (const from of [217.5, 600.5]) for (let i = 0; i < 18; i++) {
      const near = 1 - Math.min(1, Math.abs(i / 17 - 0.5) * 2)
      const pass = Math.exp(-((((i / 17 - sweep * 0.9 + (from > 400 ? 0.4 : 0)) % 1 + 1) % 1) / 0.12))
      this.dot(from + i * 6.35, 461.5, 0.55 + near * 0.45, `rgb(${tint('150 214 226')} / ${0.18 + near * 0.55 + pass * 0.5})`)
    }

    if (!viewing) {
    // The faint shape belongs to the design. What shines is real: one star per memory or note.
    const lines = (pairs: [number, number][], alpha: number) => {
      g.lineWidth = 0.45
      g.strokeStyle = `rgb(${tint('61 140 154')} / ${alpha})`
      g.beginPath()
      for (const [a, b] of pairs) if (STARS[a] && STARS[b]) { g.moveTo(STARS[a][0], STARS[a][1]); g.lineTo(STARS[b][0], STARS[b][1]) }
      g.stroke()
    }
    lines(LINKS, 0.32)
    lines(stars.links, 0.95)
    STARS.forEach(([x, y, r], i) => {
      const real = i < stars.count
      const shine = (0.72 + 0.28 * Math.sin(time * (0.9 + (i % 5) * 0.35) + i)) * (real ? 1 : 0.28)
      this.dot(x, y, r * 2.4, `rgb(${tint('70 200 220')} / ${(real ? 0.2 : 0.1) * shine})`)
      this.dot(x, y, r, `rgb(${tint('214 250 252')} / ${shine})`)
    })
    SPARK.forEach(([x, y], i) => this.dot(x, y + Math.sin(time * (busy[4] ? 5 : 1.1) + i) * (busy[4] ? 1.6 : 0.7), 0.85, `rgb(${tint('111 155 224')})`))
    }

    // Rings of light around the microphone.
    for (const [r, speed, size] of [[17.6, 1.6, 0.9], [22.8, -1.1, 0.7]] as const) for (const half of [0, Math.PI]) {
      const a = sweep * speed * Math.PI * 2 + half
      for (let s = 0; s < 10; s++) {
        g.strokeStyle = `rgb(${tint('110 226 245')} / ${(1 - s / 10) * (0.35 + glow * 0.4 + level * 0.4)})`
        g.lineWidth = size
        g.beginPath()
        g.arc(69.7, 361, r * (1 + level * 0.1), a - (s + 1) * 0.11 * Math.sign(speed), a - s * 0.11 * Math.sign(speed), speed < 0)
        g.stroke()
      }
    }
  }

  private dot(x: number, y: number, r: number, color: string): void {
    this.g.fillStyle = color
    this.g.beginPath()
    this.g.arc(x, y, r, 0, Math.PI * 2)
    this.g.fill()
  }

  /** A light with a fading tail that travels around a rounded box. */
  private run(b: Box, position: number, tail: number, width: number, strength: number): void {
    const { g } = this
    const length = 2 * (b.w + b.h) - (8 - 2 * Math.PI) * b.r
    const parts = 9
    const piece = (length * tail) / parts
    g.lineWidth = width
    for (let i = 0; i < parts; i++) {
      g.strokeStyle = `rgb(${tint('84 205 240')} / ${Math.min(1, ((parts - i) / parts) ** 1.6 * strength)})`
      g.setLineDash([piece * 1.04, length - piece * 1.04])
      g.lineDashOffset = -((((position % 1) + 1) % 1) * length - i * piece)
      g.beginPath()
      g.roundRect(b.x + 0.35, b.y + 0.35, b.w - 0.7, b.h - 0.7, b.r)
      g.stroke()
    }
    g.setLineDash([])
  }
}
